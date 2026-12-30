/**
 * Issue 254 (task da1): what posting would refuse an invoice draft for,
 * asked before a Human decides, by the checks posting itself makes:
 *
 * - DISCOUNT_ACCOUNT_MISSING: it takes a discount and the company has no
 *   discount account (Invoice.discountAccountRefusal).
 * - RETURN_PAST_INVOICE: it returns more than is still unreturned
 *   (Invoice.validateReturnQuantities), say after another credit note posted.
 * - DRAFTED_BEFORE_IT_ASKED: a debit note from before issue 379's question
 *   (draftedBefore.ts).
 * - INVOICE_SOURCE_GONE: the receipt or shipment it was made from is
 *   cancelled, or isn't posted (invoiceDraftProblem). No tool drafts an
 *   invoice from a draft one; if one ever does, asking for the invoice alone
 *   is refused until its source posts.
 *
 * request_approval, request_batch_approval and the decision to approve
 * either refuse it; a request already waiting, or approved, says so
 * (`cantPost`). Rejecting always works. Read-only.
 *
 * Ask before anything reads the draft's posting: with no discount account
 * there is none to read.
 *
 * In a batch, no document is refused that would post today:
 * - an invoice whose receipt or shipment is an earlier draft of the batch
 *   posts after it, so it is let through (`earlier`);
 * - a return is judged after the batch's earlier ones of the same invoice
 *   (issues 273, 288): two that fit alone but not together are refused, as
 *   posting would stop at the second;
 * - a till session's documents are asked for the discount account only: its
 *   sales post before its returns, and one return would hold them all back.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { DiscountAccountMissingError } from 'models/baseModels/Invoice/discountAccount';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { inOneRead } from 'models/inventory/readOnce';
import { discountPastReceiptFacts } from 'models/inventory/discountPastReceipt';
import { invoiceDraftProblem } from 'models/inventory/stockLinkChecks';
import { ModelNameEnum } from 'models/types';
import { DRAFTED_BEFORE, draftedBefore } from './draftedBefore';
import { AgentToolError, SET_DISCOUNT_ACCOUNT } from './errors';
import { notPostable } from './outflowsPostable';
import { deferredLineProblem } from './deferredLine';
import { prepaidDiscountProblem } from './prepaidLine';
import { saysWhatToDo, TRANSFER_OF } from './stockLinkView';
import type { CantPostView } from './viewTypes';

export const RETURN_PAST_INVOICE = 'RETURN_PAST_INVOICE';
export const INVOICE_SOURCE_GONE = 'INVOICE_SOURCE_GONE';

export interface InvoiceRefusal {
  code: string;
  /** Posting's own words. */
  message: string;
  /** What the agent does about it; '' when the message says it. */
  fix: string;
  /** DISCOUNT_ACCOUNT_MISSING: the discount, formatted. */
  discount?: string;
  /** Issue 253: what the page says in its own words. */
  facts?: CantPostView['facts'];
}

/** `<schema>/<name>` of the drafts, still drafts, a batch posts before it. */
export type EarlierDrafts = ReadonlySet<string>;

export const draftKey = (d: { schemaName: string; name?: unknown }) =>
  `${d.schemaName}/${String(d.name)}`;

/** Why posting would refuse this invoice draft now, or null. */
export function invoiceRefusal(
  ...args: Parameters<typeof refusalOf>
): ReturnType<typeof refusalOf> {
  return inOneRead(args[0].fyo, () => refusalOf(...args));
}

async function refusalOf(
  doc: Doc,
  earlier?: EarlierDrafts
): Promise<InvoiceRefusal | null> {
  if (
    (doc.schemaName !== ModelNameEnum.SalesInvoice &&
      doc.schemaName !== ModelNameEnum.PurchaseInvoice) ||
    doc.submitted ||
    doc.cancelled
  )
    return null;
  const invoice = doc as Invoice;
  const missing: DiscountAccountMissingError | null =
    await invoice.discountAccountRefusal();
  if (missing)
    return {
      code: missing.code,
      message: missing.message,
      fix: SET_DISCOUNT_ACCOUNT,
      discount: missing.discount,
    };
  if (invoice.tillSession) return null;
  try {
    await invoice.validateReturnQuantities();
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    const first = (await invoice.plannedReturnsBefore()).map((r) => r.name);
    if (first.length)
      return {
        code: RETURN_PAST_INVOICE,
        message: `${err.message} This batch posts ${first.join(
          ', '
        )} first, which brings back goods of the same ${
          invoice.isSales ? 'sale' : 'bill'
        }. Take ${String(doc.name)} out of the batch.`,
        fix: 'Discard it (discard_draft); draft a return of what is left, if anything is. Then ask for the batch again.',
      };
    return {
      code: RETURN_PAST_INVOICE,
      message: err.message,
      fix: 'Discard it (discard_draft); draft a return of what is left, if anything is.',
    };
  }
  // Issue 379: made before it asked about goods at another price.
  const before = await draftedBefore(doc);
  if (before) return { code: DRAFTED_BEFORE, message: `${before}.`, fix: '' };
  const source = await sourceProblem(doc, earlier);
  return source
    ? {
        code: INVOICE_SOURCE_GONE,
        message: `${source}.`,
        fix: saysWhatToDo(source)
          ? ''
          : 'Discard it (discard_draft), or draft one for what was received or shipped.',
        ...(await billFacts(doc, source)),
      }
    : null;
}

/** Issue 253: the same reason as facts, where the page has words for it. */
async function billFacts(doc: Doc, source: string) {
  const why = await discountPastReceiptFacts(doc.fyo, doc as Invoice);
  if (!why?.severalPrices || why.words !== source) return {};
  const { receipt, items, currency } = why.severalPrices;
  return {
    facts: {
      why:
        why.severalPrices.why === 'part'
          ? 'severalPricesPart'
          : 'severalPricesCurrency',
      receipt,
      item: items.join(', '),
      currency,
    },
  };
}

async function sourceProblem(doc: Doc, earlier?: EarlierDrafts) {
  const problem = await invoiceDraftProblem(doc.fyo, doc);
  if (!problem || !earlier) return problem;
  // A draft that posts before it: not posted yet, but it will be.
  const source = {
    schemaName: TRANSFER_OF[doc.schemaName],
    name: doc.backReference,
  };
  return earlier.has(draftKey(source)) ? null : problem;
}

const withFix = (doc: Doc, r: InvoiceRefusal) =>
  [notPostable(doc, r.message), r.fix].filter(Boolean).join(' ');

const details = (doc: Doc, r: InvoiceRefusal, field: string) => ({
  field,
  coreCode: r.code,
  schemaName: doc.schemaName,
  name: doc.name as string,
  ...(r.discount ? { discount: r.discount } : {}),
});

/**
 * Issue 319: a prepaid line beside a discount the core posts apart, or a line
 * for income in advance that this invoice can't have. Posting
 * would take it, so only a request is refused, never one already made.
 */
async function prepaidRefusal(doc: Doc): Promise<InvoiceRefusal | null> {
  if (doc.submitted || doc.cancelled) return null;
  const problem =
    (await prepaidDiscountProblem(doc)) ?? (await deferredLineProblem(doc));
  return problem && { ...problem, message: `${problem.message}.`, fix: '' };
}

/** request_approval: refused before an approval is spent on it. */
export async function assertInvoiceRequestable(
  doc: Doc,
  field: string
): Promise<void> {
  const r = (await invoiceRefusal(doc)) ?? (await prepaidRefusal(doc));
  if (!r) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${withFix(doc, r)}${
      r.discount ? ' Then ask for approval again.' : ''
    } No approval was requested.`,
    details(doc, r, field)
  );
}

/** request_batch_approval: one document's issue, or null. */
export async function invoiceIssue(
  doc: Doc,
  earlier: EarlierDrafts
): Promise<{ message: string; coreCode: string } | null> {
  const r = (await invoiceRefusal(doc, earlier)) ?? (await prepaidRefusal(doc));
  return r
    ? {
        message: withFix(doc, r),
        coreCode: r.code,
      }
    : null;
}

/**
 * The decision to approve `what` ("Approval APR-…", "Approval batch APB-…"):
 * refused, nothing signed. Asked before whether the draft changed, so an
 * account removed since the request is named.
 */
export async function assertInvoiceApprovable(
  doc: Doc,
  what: string,
  /** In a batch: the drafts before it. */
  earlier?: EarlierDrafts
): Promise<void> {
  const r = await invoiceRefusal(doc, earlier);
  if (!r) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} can't be approved: ${notPostable(
      doc,
      r.message
    )} Nothing was approved; you can still reject ${
      earlier ? 'the batch' : 'it'
    }.`,
    { ...details(doc, r, 'id'), reason: 'CANT_POST' }
  );
}
