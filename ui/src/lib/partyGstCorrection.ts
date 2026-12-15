/**
 * Issue 120, task gn1: the owner's page to correct, or remove, a Singapore
 * customer's wrong GST registration number (pages/PartyGstCorrection.vue),
 * its pure parts. Product/UX's sketch: team/task/gn1/PRODUCTUX-1.md.
 *
 * The view: GET /api/view/party-gst-correction?party (the server's
 * agent-tools/partyGstCorrection.ts). The write: the owner's
 * POST /api/approvals/settings `partyGstRegistrationCorrection
 * {party, from, to}`. Nothing posted changes: a posted sale keeps the
 * number it was issued with, and a credit note plus a new invoice then
 * carry the right one.
 */
import { ApiError } from './api';

export interface IssuedSale {
  name: string;
  date: string | null;
  total: string;
  currency: string | null;
  isReturn: boolean;
  invoiceNowPrepared: boolean;
}

export interface PartyGstCorrectionView {
  party: { name: string; gstRegistrationNumber: string | null };
  postedInvoices: { sales: number; purchase: number; count: number };
  /** Newest first, at most 200. */
  issuedWithNumber: IssuedSale[];
  issuedWithNumberCount: number;
  approvedDrafts: number;
  reprintFromParty: number;
  customerAccountingSales: number;
}

export type GstChoice = '' | 'correct' | 'remove';

export interface GstEntries {
  choice: GstChoice;
  number: string;
  reason: string;
}

export const emptyGstEntries = (): GstEntries => ({
  choice: '',
  number: '',
  reason: '',
});

/**
 * Kept for the page's session, by party, as the confirm page keeps its own
 * (lib/invoiceNowConfirm.ts confirmKept): following a sale's link and
 * coming Back keeps the choice, the number and the reason. Cleared once
 * the correction saves.
 */
export const gstKept = new Map<string, GstEntries>();

/** Rows shown before "Show all" (Product/UX: ten, newest first). */
export const GST_SHOWN = 10;
/** The most the view lists. */
export const GST_LISTED = 200;

/** The route's props: `?party=` as the page's `party` ('' when none). */
export const gstRouteProps = (r: {
  query: Record<string, unknown>;
}): { party: string } => ({
  party: typeof r.query.party === 'string' ? r.query.party : '',
});

type T = (key: string, params?: Record<string, string | number>) => string;

/** A number as shown, its hyphens non-breaking (never as sent). */
export const shownGst = (n: string) => n.replace(/-/g, '‑');

/** The number as the server stores it: trimmed and uppercased. */
export const gstToSend = (n: string) => n.trim().toUpperCase();

/**
 * "What this does": the lines that change, for the choice (Product/UX:
 * follows the choice; a line whose count is 0 is left out).
 */
export function changeLines(
  t: T,
  v: PartyGstCorrectionView,
  choice: Exclude<GstChoice, ''>
): string[] {
  const remove = choice === 'remove';
  const out = [t(remove ? 'partyGst.change.newRemove' : 'partyGst.change.new')];
  if (v.approvedDrafts)
    out.push(t('partyGst.change.drafts', { count: v.approvedDrafts }));
  if (v.reprintFromParty)
    out.push(
      t(remove ? 'partyGst.change.reprintRemove' : 'partyGst.change.reprint', {
        count: v.reprintFromParty,
      })
    );
  if (v.postedInvoices.purchase)
    out.push(
      t(
        remove
          ? 'partyGst.change.purchasesRemove'
          : 'partyGst.change.purchases',
        { count: v.postedInvoices.purchase }
      )
    );
  return out;
}

/** The line above Confirm: what will be recorded; null until it can say. */
export function gstSummary(
  t: T,
  from: string,
  choice: GstChoice,
  number: string
): string | null {
  if (choice === 'remove')
    return t('partyGst.summary.remove', { from: shownGst(from) });
  const to = gstToSend(number);
  if (choice === 'correct' && to)
    return t('partyGst.summary.correct', {
      from: shownGst(from),
      to: shownGst(to),
    });
  return null;
}

/** Where a refusal belongs on the page (by its reason and field, never its words). */
export type GstRefusal = 'moved' | 'same' | 'number' | 'none' | 'other';

export function gstRefusal(err: unknown): GstRefusal {
  if (!(err instanceof ApiError)) return 'other';
  const d = (err.details ?? {}) as { field?: unknown; reason?: unknown };
  if (d.reason === 'PARTY_GST_NUMBER_MOVED') return 'moved';
  if (d.reason === 'PARTY_GST_NUMBER_SAME') return 'same';
  if (d.reason === 'PARTY_HAS_NO_GST_NUMBER') return 'none';
  if (/(^|\.)to$/.test(String(d.field ?? ''))) return 'number';
  return 'other';
}
