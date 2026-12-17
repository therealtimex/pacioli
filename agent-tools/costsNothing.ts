/**
 * Issue 208: `costsNothing` beside a stock document: the goods it takes out
 * (or took out, once posted) at a cost of 0, as the stock there is worth less than nothing, so an approver
 * doesn't read it as a missing cost. Read live, for display only: not in
 * contentHash, the snapshot, the posting or the signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { costsNothingOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { CostsNothingRow } from './viewTypes';

const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
];

/** `{ costsNothing }` for a stock document that has some; else nothing. */
export async function costsNothingIn(
  doc: Doc
): Promise<{ costsNothing?: CostsNothingRow[] }> {
  if (!STOCK.includes(doc.schemaName)) return {};
  const rows = await costsNothingOf(doc);
  if (!rows.length) return {};
  return {
    costsNothing: rows.map((r) => ({
      ...r,
      posted: Boolean(doc.submitted),
      worth: r.worth && moneyToString(r.worth),
    })),
  };
}

/** The same for an approval's answer. */
export async function withCostsNothing(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<{ costsNothing?: CostsNothingRow[] }> {
  const { schemaName, name } = approval;
  if (!STOCK.includes(schemaName) || !(await fyo.db.exists(schemaName, name)))
    return {};
  return await costsNothingIn(
    await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
  );
}
