/**
 * #17/#51 on an approval page: each line's unit "as entered".
 *
 * - A snapshot in shape 3 (#51) carries it, signed: read from the snapshot
 *   (lib/catalog signedEnteredUnits), shown as "As entered: …".
 * - An older snapshot does not: the live document's `inUnit`, only while
 *   the snapshot still describes the draft (lib/catalog enteredUnits: the
 *   core's `current`, or the same hash), and labelled "as entered, not
 *   signed".
 *
 * The live document is read either way, for the stock unit's name (an
 * item's master data, a label only). Any failure shows the signed lines
 * alone (the signed path still shows its units, without the stock name).
 */
import { enteredUnits, isSignedShape, signedEnteredUnits } from './catalog';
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
  current?: boolean;
  snapshot?: unknown;
}): Promise<(EnteredUnit | null)[] | null> {
  if (
    !INVOICES.has(target.schemaName) ||
    (target.action ?? 'submit') !== 'submit'
  )
    return null;
  const items = (target.snapshot as { items?: unknown } | null | undefined)
    ?.items as Record<string, unknown>[] | undefined;
  if (!Array.isArray(items) || !items.length) return null;
  type Live = {
    contentHash?: string | null;
    cancelled?: boolean;
    items?: Record<string, unknown>[];
  };
  let live: Live | null = null;
  try {
    live = (
      await api.view<DocumentViewPayload>(
        token(),
        `document/${encodeURIComponent(target.schemaName)}/${encodeURIComponent(
          target.name
        )}`
      )
    ).document as unknown as Live;
  } catch {
    live = null;
  }
  let out: (EnteredUnit | null)[];
  if (items.every(isSignedShape)) {
    // The live line's stock unit only if it is the same item in that place.
    const stock = items.map((s, i) => {
      const l = live?.items?.[i];
      return l && l.item === s.item && typeof l.stockUnit === 'string'
        ? l.stockUnit
        : null;
    });
    out = signedEnteredUnits(items, stock);
  } else {
    out = enteredUnits({ approval: target, snapshotItems: items, live });
  }
  return out.some(Boolean) ? out : null;
}
