/**
 * Issue 293, part 2: record an answer about posted purchase bills. One
 * ApproverAction (`answer_purchase_payment`) and one row per bill, all or
 * nothing, on the approver route only: no agent tool sets one.
 *
 * It posts, approves and cancels nothing, and no figure of a return changes.
 * That a bill was set off, or paid by a third party or an employee, says that
 * papers exist which make its VAT deductible: only a person answers it.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { companyTodaySync } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  DUE_DATE_ANSWERS,
  needsPerson,
  PAYMENT_ANSWERS,
  PurchaseAnswer,
  PURCHASE_PAYMENT_ANSWER,
} from 'models/regionalModels/vn/PurchasePaymentAnswer';
import { ModelNameEnum } from 'models/types';
import type { Who } from './controls/answers';
import { AgentToolError, AgentToolErrorCode } from './errors';
import { addDays } from './money';
import { billsToAnswer } from './notByBank';
import {
  documentKey,
  InForce,
  postedMoments,
  purchaseAnswers,
} from './purchasePaymentAnswers';
import { assertDeciderName, recordApproverAction } from './selfApproval';

/** Bills in one answer. */
export const MAX_BILLS = 100;

export interface PurchasePaymentAnswerInput extends Who {
  about: 'dueDate' | 'payment';
  answer: PurchaseAnswer | 'undone';
  /** As the page showed them: the bill's day and, with `agreed`, the date. */
  bills: { invoice: string; day: string; dueDate?: string | null }[];
  /** With several bills: due this many days after each bill's day. */
  daysAfter?: number | null;
  payment?: { schemaName: string; name: string } | null;
  /** Set off, third party, employee: the day it counts from. */
  day?: string | null;
  /** With `agreed`: in a written contract or annex, signed before it was due. */
  inWriting?: boolean | null;
  papers?: string | null;
}

const refuse = (
  code: AgentToolErrorCode,
  message: string,
  detail: Record<string, unknown>
) => new AgentToolError(code, `${message} Nothing was recorded.`, detail);
const invalid = (field: string, message: string) =>
  refuse('VALIDATION_ERROR', `${field}: ${message}.`, {
    field,
    issues: [{ field, message }],
  });

function checkInput(input: PurchasePaymentAnswerInput, today: string) {
  const { about, answer, bills, payment, day, daysAfter } = input;
  const papers = input.papers?.trim();
  const agreed = answer === 'agreed';
  const person = needsPerson(answer);
  const answers: readonly string[] =
    about === 'payment' ? PAYMENT_ANSWERS : DUE_DATE_ANSWERS;
  if (answer !== 'undone' && !answers.includes(answer))
    throw invalid('answer', `about ${about}, one of ${answers.join(', ')}`);
  if (!bills.length || bills.length > MAX_BILLS)
    throw invalid('bills', `1 to ${MAX_BILLS} bills`);
  if (new Set(bills.map((b) => b.invoice)).size !== bills.length)
    throw invalid('bills', 'each bill once');
  if (bills.length > 1 && !(agreed && daysAfter != null))
    throw invalid(
      'bills',
      'several bills at once only with agreed and daysAfter'
    );
  if (!!payment !== (about === 'payment'))
    throw invalid('payment', 'given for an answer about a payment, only');
  if (!!day !== person)
    throw invalid(
      'day',
      'the day it counts from, given for a set-off, a third party or an employee, only'
    );
  // From before the bill, as an advance, it counts on the bill's own day.
  if (day && day > today) throw invalid('day', 'not after today');
  if (bills.some((b) => !!b.dueDate !== agreed))
    throw invalid('dueDate', 'given for each bill with agreed, only');
  if ((person || agreed) && !papers)
    throw invalid('papers', 'say which contract or papers show it');
  if (agreed && !input.inWriting)
    throw refuse(
      'BUSINESS_RULE_VIOLATION',
      "Only a day in a written contract or annex, signed before the bill was due, counts. An annex signed after the old due date doesn't count. Without one that counts, the bill stays to check.",
      { field: 'inWriting', reason: 'NOT_IN_WRITING' }
    );
}

function needPerson(input: PurchasePaymentAnswerInput, before?: InForce) {
  if (input.approverKind !== 'delegate') return;
  if (!needsPerson(input.answer) && !needsPerson(before?.answer ?? '')) return;
  throw refuse(
    'BUSINESS_RULE_VIOLATION',
    "Whether a bill was set off, or paid by a third party or an employee, is a person's to answer, and to take back, not a Delegate's.",
    { field: 'approverKind', reason: 'NEEDS_PERSON' }
  );
}

const unchanged = (
  before: InForce | undefined,
  input: PurchasePaymentAnswerInput,
  dueDate: string | null
) =>
  !!before &&
  before.answer === input.answer &&
  before.dueDate === dueDate &&
  before.day === (input.day ?? null) &&
  before.papers === (input.papers?.trim() || null);

export async function answerPurchasePayment(
  fyo: Fyo,
  input: PurchasePaymentAnswerInput
): Promise<{ changed: boolean; bills: string[]; actionId: string | null }> {
  const today = companyTodaySync(fyo);
  checkInput(input, today);
  needPerson(input);
  await assertDeciderName(fyo, input.credential, input);
  const { about, answer, payment } = input;
  const papers = input.papers?.trim() || null;
  return await withDbTransaction(fyo, async () => {
    const standing = await billsToAnswer(fyo);
    const inForce = await purchaseAnswers(fyo);
    const key = payment ? documentKey(payment) : null;
    const moments = await postedMoments(fyo, [
      ...input.bills.map((b) => ({
        schemaName: ModelNameEnum.PurchaseInvoice,
        name: b.invoice,
      })),
      ...(payment ? [payment] : []),
    ]);
    const changing: typeof input.bills = [];
    const suppliers = new Set<string>();
    for (const b of input.bills) {
      const bill = standing.get(b.invoice);
      const named = { field: 'bills', invoice: b.invoice };
      if (!bill)
        throw refuse(
          'BUSINESS_RULE_VIOLATION',
          `${b.invoice} isn't a bill Pacioli asks about: it isn't posted, it was cancelled, or that supplier's purchases of its day are under 5 million đồng.`,
          { ...named, reason: 'NOT_ASKED' }
        );
      suppliers.add(bill.supplier);
      if (bill.day !== b.day)
        throw refuse(
          'BUSINESS_RULE_VIOLATION',
          `${b.invoice} is of ${bill.day}, not ${b.day}: it changed since the page showed it. Open the list again.`,
          { ...named, reason: 'BILL_CHANGED' }
        );
      if (key && !bill.payments.has(key))
        throw refuse(
          'BUSINESS_RULE_VIOLATION',
          `${payment!.name} isn't a posted payment of ${
            b.invoice
          } whose account doesn't say cash or bank, so there is nothing to answer.`,
          { ...named, field: 'payment', reason: 'NOT_ASKED' }
        );
      const dueDate = b.dueDate ?? null;
      if (dueDate && dueDate < bill.day)
        throw invalid(
          'dueDate',
          `${b.invoice} can't be due before its own day, ${bill.day}`
        );
      if (dueDate && input.daysAfter != null) {
        const by = addDays(bill.day, input.daysAfter);
        if (by !== dueDate)
          throw invalid(
            'dueDate',
            `${b.invoice}: ${input.daysAfter} days after ${bill.day} is ${by}, not ${dueDate}`
          );
      }
      for (const at of [
        moments.get(
          documentKey({
            schemaName: ModelNameEnum.PurchaseInvoice,
            name: b.invoice,
          })
        ),
        ...(key ? [moments.get(key)] : []),
      ])
        if (!at)
          throw refuse(
            'BUSINESS_RULE_VIOLATION',
            `${b.invoice}: it, or its payment, posted nothing to the books, so an answer can't be tied to it.`,
            { ...named, reason: 'NOT_POSTED' }
          );
      const of = inForce.get(b.invoice);
      const before = key ? of?.payments.get(key) : of?.dueDate;
      needPerson(input, before);
      if (answer === 'undone' && !before)
        throw refuse(
          'BUSINESS_RULE_VIOLATION',
          `${b.invoice} has no such answer to take back.`,
          { ...named, reason: 'NOTHING_TO_UNDO' }
        );
      if (!unchanged(before, input, dueDate)) changing.push(b);
    }
    if (suppliers.size > 1)
      throw invalid('bills', 'several bills at once only of one supplier');
    if (!changing.length) return { changed: false, bills: [], actionId: null };
    const actionId = await recordApproverAction(fyo, {
      action: 'answer_purchase_payment',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: papers ?? answer,
      detail: {
        about,
        answer,
        supplier: standing.get(changing[0].invoice)!.party,
        bills: changing.map((b) => ({
          invoice: b.invoice,
          day: b.day,
          total: standing.get(b.invoice)!.total,
          ...(b.dueDate ? { dueDate: b.dueDate } : {}),
        })),
        ...(input.daysAfter != null ? { daysAfter: input.daysAfter } : {}),
        ...(payment ? { payment } : {}),
        ...(input.day ? { day: input.day } : {}),
        credential: input.credential,
      },
    });
    for (const b of changing) {
      const doc = fyo.doc.getNewDoc(
        PURCHASE_PAYMENT_ANSWER,
        {
          name: await nextName(fyo, b.invoice),
          invoice: b.invoice,
          invoicePosted: moments.get(
            documentKey({
              schemaName: ModelNameEnum.PurchaseInvoice,
              name: b.invoice,
            })
          ),
          about,
          answer,
          ...(b.dueDate ? { dueDate: b.dueDate } : {}),
          ...(input.day ? { day: input.day } : {}),
          ...(payment
            ? {
                referenceType: payment.schemaName,
                referenceName: payment.name,
                referencePosted: moments.get(key!),
              }
            : {}),
          ...(papers ? { papers } : {}),
          approverId: input.approverId,
          approverKind: input.approverKind,
          credential: input.credential,
          actionId,
        } as DocValueMap,
        false
      );
      await doc.sync();
    }
    return { changed: true, bills: changing.map((b) => b.invoice), actionId };
  });
}

/** By the bill, not by a prefix: `PINV-1-` starts PINV-1-0001's too. */
async function nextName(fyo: Fyo, invoice: string): Promise<string> {
  const rows = await fyo.db.getAllRaw(PURCHASE_PAYMENT_ANSWER, {
    fields: ['name'],
    filters: { invoice },
  });
  const name = `${invoice}-${String(rows.length + 1).padStart(4, '0')}`;
  if (await fyo.db.exists(PURCHASE_PAYMENT_ANSWER, name))
    throw refuse('CONFLICT', `The answer ${name} is there already.`, {
      reason: 'NAME_TAKEN',
    });
  return name;
}
