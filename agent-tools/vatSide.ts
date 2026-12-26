/**
 * core2 r183 (r179's one follow-up; Product/UX's S3 on ui r183, verifier-2's
 * S4-1 on r179): a Vietnamese invoice drafted before r179 with the other
 * side's VAT template (a sale on VAT-10-IN) saves no more, but an older
 * draft could still be sent for approval and approved, and only its submit
 * was refused: the owner saw "Approved" and nothing posted.
 *
 * Now, as a stale close or changed pricing is:
 * - request_approval and request_batch_approval refuse it (the agent's
 *   words: r179's sentence, then "Update the draft's line N to …, then ask
 *   again.");
 * - approving refuses it (the owner's words: r179's sentence, then "Reject
 *   it, and your agent drafts it again with …"), for requests made before
 *   this round;
 * - the approval carries `vatWrongSide` so the page can withhold Approve.
 * Issue 261: also a company's own template that posts to the other side's
 * account, Singapore, and a purchase order asking for its sign-off
 * (models/baseModels/Tax/wrongSide.ts has the rule). A till's sale can't be
 * updated, so its way out is to discard it and ring it up again.
 * Issue 403: and a bill whose tax puts the VAT on imports on the supplier's
 * debt. It has a code of its own, and its way out is no tax on the line.
 * Read-only: nothing here changes the draft.
 */
import type { Doc } from 'fyo/model/doc';
import {
  CUSTOMER_RETURN_WORDS,
  takeItOff,
  takesWords,
  WrongSide,
  wrongSideCode,
  wrongSideOf,
} from 'models/baseModels/Tax/wrongSide';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';

const DOCUMENTS: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.SalesOrder,
  ModelNameEnum.PurchaseOrder,
];

/** The approval's mark, with the owner's sentence; null when it's fine. */
export interface VatWrongSideMark extends WrongSide {
  /** A sale rung up at a till. */
  till: boolean;
  /** r179's sentence, then the owner's way out (Product/UX words-core2-r183). */
  ownerSentence: string;
}

const isDraft = (doc: Doc) =>
  !doc.submitted &&
  !doc.cancelled &&
  (doc.schemaName === ModelNameEnum.SalesOrder ||
  doc.schemaName === ModelNameEnum.PurchaseOrder
    ? (doc.status ?? 'draft') === 'draft'
    : true);

const withReturn = (wrong: WrongSide, words: string) =>
  wrong.customerReturn ? `${words} ${CUSTOMER_RETURN_WORDS}` : words;

export async function vatWrongSideOf(
  doc: Doc
): Promise<VatWrongSideMark | null> {
  if (!DOCUMENTS.includes(doc.schemaName) || !isDraft(doc)) return null;
  const wrong = await wrongSideOf(doc);
  if (!wrong) return null;
  if (wrong.way)
    return {
      ...wrong,
      till: false,
      ownerSentence: `${wrong.sentence} Reject it, and your agent drafts it again without that tax. ${wrong.way}`,
    };
  const till = Boolean(doc.tillSession);
  const takes = takesWords(wrong);
  return {
    ...wrong,
    till,
    ownerSentence: withReturn(
      wrong,
      till
        ? `${wrong.sentence} Reject it, and set ${wrong.item}'s tax to ${takes}. Then discard this sale at the till and ring it up again in the next session, with the same day, amount and way of paying.`
        : `${wrong.sentence} Reject it, and your agent drafts it again with ${takes}.`
    ),
  };
}

/** The agent's words at request: what to change, then ask again. */
export function agentVatSideWords(wrong: VatWrongSideMark): string {
  if (wrong.way)
    return `${wrong.sentence} ${takeItOff(wrong)} ${wrong.way} Then ask again.`;
  const takes = takesWords(wrong);
  return withReturn(
    wrong,
    wrong.till
      ? `${wrong.sentence} A till's sale can't be updated: set ${wrong.item}'s tax to ${takes} (update_item), have the sale discarded at the till, close the till again, and have the sale rung up again in the next session with the same day, amount and way of paying.`
      : `${wrong.sentence} Update the draft's line ${wrong.line} to ${takes}, then ask again.`
  );
}

const detailsOf = (doc: Doc, wrong: VatWrongSideMark) => ({
  coreCode: wrongSideCode(wrong),
  schemaName: doc.schemaName,
  name: doc.name as string,
  kind: wrong.kind,
  side: wrong.side,
  line: wrong.line,
  item: wrong.item,
  tax: wrong.tax,
  account: wrong.account,
  takes: wrong.takes,
  fits: wrong.fits,
  customerReturn: wrong.customerReturn,
  till: wrong.till,
  ...(wrong.way
    ? {
        way: wrong.way,
        effect: wrong.effect,
        noDeduction: wrong.noDeduction,
      }
    : {}),
});

/** request_approval: refused before an approval is spent on it. */
export async function assertVatSideRequestable(
  doc: Doc,
  field: string
): Promise<void> {
  const wrong = await vatWrongSideOf(doc);
  if (!wrong) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${agentVatSideWords(wrong)} No approval was requested.`,
    { field, ...detailsOf(doc, wrong) }
  );
}

/** Approving: refused, in the owner's words. */
export async function assertVatSideApprovable(
  doc: Doc,
  field: string
): Promise<void> {
  const wrong = await vatWrongSideOf(doc);
  if (!wrong) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${wrong.ownerSentence}`,
    { field, reason: wrongSideCode(wrong), ...detailsOf(doc, wrong) }
  );
}
