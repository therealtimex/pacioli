/**
 * Issue 208: `costsNothing` beside a stock document: the goods it takes out
 * (or took out, once posted) at a cost of 0, as the stock there is worth
 * less than nothing, so an approver doesn't read it as a missing cost. Read
 * live, for display only: not in contentHash, the snapshot, the posting or
 * the signature.
 *
 * In a batch each draft's comes with the batch's earlier drafts counted as
 * posted (batches.ts), as what it signs does.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { CostsNothing, costsNothingOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { CostsNothingRow } from './viewTypes';

const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

type Said = { costsNothing?: CostsNothingRow[] };

/** `{ costsNothing }` from the core's rows; nothing when there are none. */
export function saidCostsNothing(rows: CostsNothing[], posted: boolean): Said {
  if (!rows.length) return {};
  return {
    costsNothing: rows.map((r) => ({
      ...r,
      posted,
      worth: r.worth && moneyToString(r.worth),
    })),
  };
}

/** The same for a document by itself, outside any batch. */
export async function costsNothingIn(doc: Doc): Promise<Said> {
  if (!STOCK.includes(doc.schemaName)) return {};
  return saidCostsNothing(await costsNothingOf(doc), Boolean(doc.submitted));
}

/** The same for an approval's answer. */
export async function withCostsNothing(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<Said> {
  const { schemaName, name } = approval;
  if (!STOCK.includes(schemaName) || !(await fyo.db.exists(schemaName, name)))
    return {};
  return await costsNothingIn(
    await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
  );
}
