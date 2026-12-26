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
 *
 * Issue 261: also a company's own template that posts to the other side's
 * account, Singapore, and a purchase order asking for its sign-off (`kind`).
 */
import type { ApiError } from './api';

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the approval carries (agent-tools/vatSide.ts VatWrongSideMark). */
export interface VatWrongSideMark {
  /** Left out: the pack's own template, as before issue 261. */
  kind?: 'pack' | 'code' | 'ownVat' | 'ownGst' | 'order' | 'importVat';
  line: number;
  item?: string;
  tax: string;
  /** The other side's account an own template posts to. */
  account?: string | null;
  /** The template to use; null: `fits` has the choice. */
  takes: string | null;
  fits?: string[];
  /** A Vietnamese bill: it may be a customer's own invoice for a return. */
  customerReturn?: boolean;
  /** A sale rung up at a till. */
  till?: boolean;
  /** issue 403, 'importVat': it adds the VAT to the debt, or takes it off. */
  effect?: 'adds' | 'off';
  /** And the company can't deduct VAT: it goes into the cost. */
  noDeduction?: boolean;
  sentence?: string;
  ownerSentence?: string;
}

/** KCT and KKKNT post no VAT: no account named (r179). */
const NO_VAT = /^VAT-(KCT|KKKNT)-(OUT|IN)$/;

const KEYS = {
  code: ['vatSide.salesCode', 'vatSide.purchaseCode'],
  ownVat: ['vatSide.salesOwnVat', 'vatSide.purchaseOwnVat'],
  ownGst: ['vatSide.salesOwnGst', 'vatSide.purchaseOwnGst'],
  order: ['vatSide.salesOrder', 'vatSide.purchaseOrder'],
} as const;

/** r179's sentence, in the reader's language. */
export function vatSideSentence(
  m: VatWrongSideMark,
  schemaName: string,
  t: T
): string {
  // Issue 403: on no side, so no other template stands for it.
  if (m.kind === 'importVat')
    return t(
      m.effect === 'off' ? 'vatSide.importVatOff' : 'vatSide.importVat',
      { line: m.line, tax: m.tax }
    );
  const purchase = schemaName.startsWith('Purchase');
  const key =
    m.kind && m.kind !== 'pack'
      ? KEYS[m.kind][purchase ? 1 : 0]
      : `vatSide.${purchase ? 'purchase' : 'sales'}${
          NO_VAT.test(m.tax) ? 'NoVat' : ''
        }`;
  const takes =
    m.takes ?? t('vatSide.oneOf', { list: (m.fits ?? []).join(', ') });
  return t(key, {
    line: m.line,
    tax: m.tax,
    takes,
    account: m.account ?? '',
  });
}

/**
 * The page's words: the sentence, then the way out: a waiting request is
 * rejected and drafted again; one approved before core2 r183 can't post.
 */
export function vatSideOwnerWords(
  m: VatWrongSideMark,
  schemaName: string,
  status: string,
  t: T
): string {
  const approved = status === 'approved';
  if (m.kind === 'importVat')
    return [
      vatSideSentence(m, schemaName, t),
      t(
        approved
          ? 'vatSide.wayOutImportVatApproved'
          : 'vatSide.wayOutImportVat',
        { line: m.line }
      ),
      t(m.noDeduction ? 'vatSide.importVatInCost' : 'vatSide.importVatEntry'),
      t('vatSide.importVatPaid'),
    ].join(' ');
  const out = m.till
    ? approved
      ? 'vatSide.wayOutTillApproved'
      : 'vatSide.wayOutTill'
    : `vatSide.wayOut${approved ? 'Approved' : ''}${m.takes ? '' : 'Pick'}`;
  return [
    vatSideSentence(m, schemaName, t),
    t(out, { line: m.line, takes: m.takes ?? '', item: m.item ?? '' }),
    ...(m.customerReturn ? [t('vatSide.customerReturn')] : []),
  ].join(' ');
}

/**
 * Approving refused (`details.reason` VAT_TEMPLATE_WRONG_SIDE, or issue 403's
 * IMPORT_VAT_ON_SUPPLIER; a page open from before): the same words as the
 * page; null for another refusal.
 */
export function vatSideRefusalWords(err: ApiError, t: T): string | null {
  const d = (err.details ?? {}) as Record<string, unknown>;
  const imported = d.reason === 'IMPORT_VAT_ON_SUPPLIER';
  if (d.reason !== 'VAT_TEMPLATE_WRONG_SIDE' && !imported) return null;
  const mark = d as unknown as VatWrongSideMark;
  const line = Number(d.line);
  const schemaName = typeof d.schemaName === 'string' ? d.schemaName : '';
  const known =
    imported || mark.takes || (Array.isArray(mark.fits) && mark.fits.length);
  if (!Number.isInteger(line) || !mark.tax || !known) return null;
  return vatSideOwnerWords({ ...mark, line }, schemaName, 'pending', t);
}
