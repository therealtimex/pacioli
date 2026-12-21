/**
 * Issue 245 round 3 (task dw3): a payment's amount, write-off and rows are
 * whole minor units of the company currency, or the approval would sign one
 * amount (its posting at the minor unit) and the ledger post another
 * (models/baseModels/Payment/moneyPrecision.ts, which the submit asks too).
 *
 * - create_draft_payment refuses such an input before drafting
 *   (AMOUNT_TOO_PRECISE, WRITE_OFF_TOO_PRECISE), naming the exact values
 *   nearest it; against an invoice that already owes a finer amount (an
 *   older file), its full settlement first, and only exact parts of it.
 * - A draft holding one made another way (the model, a bank line, an older
 *   file): request_approval and request_batch_approval refuse it, and an
 *   approval already waiting for it can only be rejected.
 * Read-only: nothing here changes or rounds a draft.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  PaymentInexact,
  againstLegacy,
  companyMinorUnit,
  inexactAt,
  insteadWords,
  legacyOf,
  paymentInexact,
  settlesLegacyOutstanding,
} from 'models/baseModels/Payment/moneyPrecision';
import type { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, FieldIssue } from './errors';
import { notPostable } from './outflowsPostable';

/**
 * The exact values named, in params: below and above the value given.
 * Against a legacy balance only those below what is owed are named, so
 * one side, or both, can be null.
 */
const nearestParams = (x: { value: string; nearest: string[] }) => {
  const given = x.value.replace(/^-/, '');
  const [whole, frac = ''] = given.split('.');
  const units = (v: string, width: number) => {
    const [i, f = ''] = v.replace(/^-/, '').split('.');
    return BigInt(i + f.padEnd(width, '0').slice(0, width));
  };
  const width = Math.max(
    frac.length,
    ...x.nearest.map((n) => (n.split('.')[1] ?? '').length)
  );
  const at = units(whole + (frac ? `.${frac}` : ''), width);
  return {
    nearestBelow: x.nearest.find((n) => units(n, width) < at) ?? null,
    nearestAbove: x.nearest.find((n) => units(n, width) > at) ?? null,
  };
};

const legacyParams = (legacy?: {
  invoice: string;
  outstanding: string;
}): Record<string, string> =>
  legacy ? { invoice: legacy.invoice, outstanding: legacy.outstanding } : {};

const partialOn = (fyo: Fyo) =>
  !!fyo.singles.AccountingSettings?.enablePartialPayment;

/**
 * create_draft_payment: `given` (the input `amount` or `writeoff`) when it
 * is finer than the company currency, as the field's refusal; else null.
 * An `amount` equal to `outstanding`, the invoice's stored outstanding,
 * when that is itself finer (lead's BLOCKED-1: a legacy balance paid in
 * full; the tool drafts one row of `amount`) is not refused; any other
 * finer amount against it is refused naming that full settlement, and
 * only exact parts of it (lead's reading decision 1, B1). A write-off
 * never passes `outstanding`.
 */
export function moneyTooPrecise(
  fyo: Fyo,
  field: 'amount' | 'writeoff',
  given: string,
  outstanding?: Money | null,
  invoice?: string
): FieldIssue | null {
  const unit = companyMinorUnit(fyo);
  const found = unit ? inexactAt(given, unit.decimals) : null;
  if (!unit || !found) return null;
  if (
    field === 'amount' &&
    settlesLegacyOutstanding(fyo.pesa(given), outstanding, unit.decimals)
  )
    return null;
  const inexact = againstLegacy(
    found,
    field === 'amount' ? legacyOf(invoice, outstanding, unit.decimals) : null,
    partialOn(fyo)
  );
  const what = field === 'writeoff' ? 'a write-off of' : 'an amount of';
  return {
    field,
    code: field === 'writeoff' ? 'WRITE_OFF_TOO_PRECISE' : 'AMOUNT_TOO_PRECISE',
    message: `${what} ${inexact.value} has more decimals than ${
      unit.currency
    } has (${
      unit.decimals
    }), so it can't post exactly as given. Give it as ${insteadWords(
      inexact,
      unit.currency
    )}. Nothing was saved.`,
    params: {
      [field]: inexact.value,
      currency: unit.currency,
      decimals: unit.decimals,
      ...nearestParams(inexact),
      ...legacyParams(inexact.legacy),
    },
  };
}

/** A draft Payment's value finer than the company currency, or null. */
export async function paymentInexactOf(
  doc: Doc
): Promise<PaymentInexact | null> {
  if (doc.schemaName !== ModelNameEnum.Payment) return null;
  if (doc.submitted || doc.cancelled) return null;
  return paymentInexact(doc);
}

/** The agent's words at request: the core's sentence, then the way out. */
function agentWords(x: PaymentInexact): string {
  return `${
    x.sentence
  } Discard it (discard_draft) and draft it again with ${insteadWords(
    x,
    x.currency
  )}.`;
}

const details = (doc: Doc, x: PaymentInexact, field: string) => ({
  field,
  coreCode: x.code,
  schemaName: doc.schemaName,
  name: doc.name as string,
  paymentField: x.field,
  ...(x.row !== undefined ? { row: x.row } : {}),
  ...(x.invoice ? { invoice: x.invoice } : {}),
  value: x.value,
  currency: x.currency,
  decimals: x.decimals,
  ...nearestParams(x),
  ...(x.legacy
    ? { invoice: x.legacy.invoice, outstanding: x.legacy.outstanding }
    : {}),
});

/** request_approval: refused before an approval is spent on it. */
export async function assertPaymentExactRequestable(
  doc: Doc,
  field: string
): Promise<void> {
  const x = await paymentInexactOf(doc);
  if (!x) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${notPostable(doc, agentWords(x))} No approval was requested.`,
    details(doc, x, field)
  );
}

/** request_batch_approval: one document's issue, or null. */
export async function paymentInexactIssue(
  doc: Doc
): Promise<{ message: string; coreCode: string } | null> {
  const x = await paymentInexactOf(doc);
  return x
    ? { message: notPostable(doc, agentWords(x)), coreCode: x.code }
    : null;
}

/**
 * The decision to approve `what` ("Approval APR-…", "Approval batch APB-…"),
 * for a request made before this check: refused, nothing signed.
 */
export async function assertPaymentExactApprovable(
  doc: Doc,
  what: string,
  batch: boolean
): Promise<void> {
  const x = await paymentInexactOf(doc);
  if (!x) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} can't be approved: ${notPostable(
      doc,
      x.sentence
    )} Nothing was approved; reject ${
      batch ? 'the batch' : 'it'
    }. Then it is drafted again with ${insteadWords(x, x.currency)}.`,
    { ...details(doc, x, 'id'), reason: x.code }
  );
}
