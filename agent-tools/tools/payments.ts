/**
 * record_payment — receive money against one submitted sales invoice.
 *
 * Builds a Payment through the Payment model, saves it as a draft, records
 * the draft on the idempotency row, then submits it. If submission fails the
 * draft is deleted. If the server dies between the two steps, a retry with
 * the same key finds the recorded draft and submits that one instead of
 * creating another.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import {
  PAYMENT,
  SALES_INVOICE,
  docStatus,
  ledgerEntriesFor,
  loadDoc,
  loadRaw,
} from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { CallHandle } from '../store';
import { WriteTool } from '../types';

const input = s.object({
  ...writeFields,
  invoice: s.string({ max: 200, description: 'Submitted sales invoice name, e.g. "SINV-1001".' }),
  amount: s.money({
    positive: true,
    description:
      'Amount received, decimal string, > 0 and <= the invoice outstanding amount. Less than the outstanding is a partial payment (requires enablePartialPayment).',
  }),
  date: s.date('Payment date, YYYY-MM-DD. Required.'),
  paymentAccount: s.string({
    max: 200,
    description: 'Cash or Bank account receiving the money (see get_company_context.accounts).',
  }),
  paymentMethod: s.string({
    max: 200,
    description: 'Payment method name, e.g. "Cash", "Bank", "Transfer" (see get_company_context.paymentMethods). Bank-type methods need referenceId and clearanceDate.',
  }),
  referenceId: s.optional(s.string({ max: 200, description: 'Bank/transfer reference.' })),
  clearanceDate: s.optional(s.date('Date the bank cleared the payment.')),
});

type Input = InferShape<typeof input.shape>;

async function serializePayment(fyo: Fyo, payment: Doc, outstandingBefore: Money | null) {
  const forRow = ((payment.for as Doc[]) ?? [])[0];
  const invoice = await loadDoc(fyo, SALES_INVOICE, forRow?.referenceName as string, 'invoice');
  const outstandingAfter = invoice.outstandingAmount as Money;
  const amount = payment.amount as Money;

  return {
    payment: {
      schemaName: PAYMENT,
      name: payment.name as string,
      submitted: Boolean(payment.submitted),
      party: payment.party as string,
      date: dateToISO(payment.date),
      amount: moneyToString(amount),
      paymentMethod: payment.paymentMethod as string,
      paymentAccount: payment.paymentAccount as string,
      receivableAccount: payment.account as string,
      referenceId: (payment.referenceId as string) || null,
      clearanceDate: dateToISO(payment.clearanceDate),
      ledgerEntries: await ledgerEntriesFor(fyo, PAYMENT, payment.name as string),
    },
    invoice: {
      name: invoice.name as string,
      grandTotal: moneyToString(invoice.grandTotal),
      outstandingBefore: moneyToString(outstandingBefore ?? outstandingAfter.add(amount)),
      outstandingAfter: moneyToString(outstandingAfter),
      status: docStatus(invoice),
    },
  };
}

async function resume(fyo: Fyo, call: CallHandle) {
  if (call.reference?.schemaName !== PAYMENT) {
    return null;
  }

  const raw = await loadRaw(fyo, PAYMENT, call.reference.name);
  if (!raw) {
    return null;
  }

  const payment = await loadDoc(fyo, PAYMENT, call.reference.name, 'idempotencyKey');
  if (!payment.submitted) {
    await payment.submit();
  }

  const reloaded = await loadDoc(fyo, PAYMENT, call.reference.name, 'idempotencyKey');
  return {
    result: await serializePayment(fyo, reloaded, null),
    reference: call.reference,
  };
}

export const recordPayment: WriteTool = {
  name: 'record_payment',
  kind: 'write',
  description:
    'Record money received against one submitted sales invoice: creates and submits a Payment (posts to the ledger) and reduces the invoice outstanding. Partial amounts are allowed when enablePartialPayment is on.',
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    const resumed = await resume(fyo, call);
    if (resumed) {
      return resumed;
    }

    const issues: FieldIssue[] = [];
    const invoice = await loadRaw(fyo, SALES_INVOICE, args.invoice);
    if (!invoice) {
      throw validationError([{ field: 'invoice', message: `SalesInvoice "${args.invoice}" does not exist` }]);
    }

    if (!invoice.submitted || invoice.cancelled) {
      issues.push({
        field: 'invoice',
        message: `SalesInvoice "${args.invoice}" is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only submitted invoices can be paid`,
      });
    }

    if (invoice.isReturn) {
      issues.push({ field: 'invoice', message: 'return invoices are not supported by record_payment' });
    }

    const outstanding = invoice.outstandingAmount as Money;
    const amount = fyo.pesa(args.amount);
    if (invoice.submitted && !invoice.cancelled) {
      if (!outstanding || outstanding.isZero()) {
        issues.push({ field: 'invoice', message: `SalesInvoice "${args.invoice}" has nothing outstanding` });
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

    const account = await loadRaw(fyo, 'Account', args.paymentAccount);
    if (!account) {
      issues.push({ field: 'paymentAccount', message: `Account "${args.paymentAccount}" does not exist` });
    } else if (account.isGroup || !['Cash', 'Bank'].includes(account.accountType as string)) {
      issues.push({ field: 'paymentAccount', message: `Account "${args.paymentAccount}" must be a non-group Cash or Bank account` });
    }

    if (issues.length) {
      throw validationError(issues);
    }

    const payment = fyo.doc.getNewDoc(PAYMENT, {}, false);
    await payment.set('party', invoice.party as string);
    await payment.set('paymentType', 'Receive');
    await payment.set('date', dateFromISO(args.date));
    await payment.set('paymentMethod', args.paymentMethod);
    await payment.set('account', invoice.account as string);
    await payment.set('paymentAccount', args.paymentAccount);
    await payment.set('for', [
      { referenceType: SALES_INVOICE, referenceName: args.invoice, amount },
    ]);
    await payment.set('amount', amount);
    if (args.referenceId) await payment.set('referenceId', args.referenceId);
    if (args.clearanceDate) await payment.set('clearanceDate', dateFromISO(args.clearanceDate));

    const problems: string[] = [];
    const forRows = (payment.for as Doc[]) ?? [];
    if (!(payment.amount as Money).eq(amount)) problems.push(`amount is ${moneyToString(payment.amount)}`);
    if (forRows.length !== 1 || !(forRows[0].amount as Money).eq(amount)) problems.push('allocation to the invoice differs from amount');
    if (payment.writeoff && !(payment.writeoff as Money).isZero()) problems.push(`writeoff is ${moneyToString(payment.writeoff)}`);
    if (payment.paymentAccount !== args.paymentAccount) problems.push(`paymentAccount is ${String(payment.paymentAccount)}`);
    if (payment.account !== invoice.account) problems.push(`account is ${String(payment.account)}`);
    if (problems.length) {
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The core changed the requested payment before saving: ${problems.join('; ')}. Nothing was saved.`,
        { problems }
      );
    }

    await payment.sync();
    const name = payment.name as string;
    await call.attach(PAYMENT, name);

    try {
      await payment.submit();
    } catch (err) {
      const draft = await loadRaw(fyo, PAYMENT, name);
      if (draft && !draft.submitted) {
        const doc = await loadDoc(fyo, PAYMENT, name, 'idempotencyKey');
        await doc.delete();
        await call.detach();
      }
      throw err;
    }

    const saved = await loadDoc(fyo, PAYMENT, name, 'idempotencyKey');
    return {
      result: await serializePayment(fyo, saved, outstanding),
      reference: { schemaName: PAYMENT, name },
    };
  },
};
