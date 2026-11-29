/**
 * #17 on an approval page: fetch the live document once and keep each line's
 * unit "as entered" only while the stored snapshot still describes it
 * (lib/catalog enteredUnits). Until #51 signs the entered unit, this is the
 * one thing an approval page takes from the live draft, and it is labelled
 * "as entered, not signed". Any failure shows the signed lines alone.
 */
import { enteredUnits } from './catalog';
import type { EnteredUnit } from './catalog';
import type { DocumentViewPayload } from './views';
import { api, token } from './useApi';

const INVOICES = new Set(['SalesInvoice', 'PurchaseInvoice']);

export async function fetchEntered(target: {
  schemaName: string;
  name: string;
  contentHash: string;
  action?: string;
  status: string;
  effectiveStatus?: string;
  snapshot?: unknown;
}): Promise<(EnteredUnit | null)[] | null> {
  if (
    !INVOICES.has(target.schemaName) ||
    (target.action ?? 'submit') !== 'submit'
  )
    return null;
  const items = (target.snapshot as { items?: unknown } | null | undefined)
    ?.items;
  if (!Array.isArray(items) || !items.length) return null;
  try {
    const live = (
      await api.view<DocumentViewPayload>(
        token(),
        `document/${encodeURIComponent(target.schemaName)}/${encodeURIComponent(
          target.name
        )}`
      )
    ).document;
    const out = enteredUnits({
      approval: target,
      snapshotItems: items as Record<string, unknown>[],
      live: live as {
        contentHash?: string | null;
        cancelled?: boolean;
        items?: Record<string, unknown>[];
      },
    });
    return out.some(Boolean) ? out : null;
  } catch {
    return null;
  }
}
