/**
 * ui vatWrongSide (core2 r183's page part; Product/UX words-core2-r183 and
 * words-vatws): a Vietnamese invoice drafted before core2 r179 on the other
 * side's VAT template (a sale on VAT-10-IN) can't be approved. The approval
 * carries `vatWrongSide { line, tax, takes, sentence, ownerSentence }` while
 * the draft is so; its status stays as it was (not stale).
 *
 * The server's sentences are English: the page words them itself from the
 * line, the template and the invoice's side (r179's rule: KCT and KKKNT post
 * no VAT, so they name no account), then the owner's way out.
 */
import type { ApiError } from './api';

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the approval carries (agent-tools/vatSide.ts VatWrongSideMark). */
export interface VatWrongSideMark {
  line: number;
  tax: string;
  takes: string;
  sentence?: string;
  ownerSentence?: string;
}

/** KCT and KKKNT post no VAT: no account named (r179). */
const NO_VAT = /^VAT-(KCT|KKKNT)-(OUT|IN)$/;

/** r179's sentence, in the reader's language. */
export function vatSideSentence(
  m: Pick<VatWrongSideMark, 'line' | 'tax' | 'takes'>,
  schemaName: string,
  t: T
): string {
  const side = schemaName === 'PurchaseInvoice' ? 'purchase' : 'sales';
  const key = `vatSide.${side}${NO_VAT.test(m.tax) ? 'NoVat' : ''}`;
  return t(key, { line: m.line, tax: m.tax, takes: m.takes });
}

/**
 * The page's words: the sentence, then the way out: a waiting request is
 * rejected and drafted again; one approved before core2 r183 can't post.
 */
export function vatSideOwnerWords(
  m: Pick<VatWrongSideMark, 'line' | 'tax' | 'takes'>,
  schemaName: string,
  status: string,
  t: T
): string {
  const out =
    status === 'approved' ? 'vatSide.wayOutApproved' : 'vatSide.wayOut';
  return `${vatSideSentence(m, schemaName, t)} ${t(out, {
    line: m.line,
    takes: m.takes,
  })}`;
}

/**
 * Approving refused (`details.reason` VAT_TEMPLATE_WRONG_SIDE, a page open
 * from before): the same words as the page; null for another refusal.
 */
export function vatSideRefusalWords(err: ApiError, t: T): string | null {
  const d = (err.details ?? {}) as Record<string, unknown>;
  if (d.reason !== 'VAT_TEMPLATE_WRONG_SIDE') return null;
  const line = Number(d.line);
  const tax = typeof d.tax === 'string' ? d.tax : '';
  const takes = typeof d.takes === 'string' ? d.takes : '';
  const schemaName = typeof d.schemaName === 'string' ? d.schemaName : '';
  if (!Number.isInteger(line) || !tax || !takes) return null;
  return vatSideOwnerWords({ line, tax, takes }, schemaName, 'pending', t);
}
