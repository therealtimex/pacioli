/**
 * Issue 425: an approved supplier's bill that would make the company file need
 * a newer Pacioli, when its page didn't say so at the yes.
 *
 * What is still to come of a bill changes when goods that aren't on it went
 * back before it posts, and an older Pacioli counts that another way
 * (models/inventory/leftOffBill.ts). The page of a request says so
 * (opensOnlyIn.ts). But the goods can go back after the yes, and an approval can
 * be older than the update. Where the bill's VAT is deducted it still posts what
 * was approved, so nothing else would stop it.
 *
 * Asked for again, the page says it, and once approved it posts, also when more
 * goes back after that. A file that needs that version already isn't asked
 * about. Nothing here is stored or signed, and it lets nothing through.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restWithoutLeftOff } from 'models/inventory/leftOffBill';
import { neededForRest } from 'models/inventory/postNeeds';
import { postedAt } from 'models/inventory/receiptBilling';
import { ModelNameEnum } from 'models/types';
import { postingDifference, postingOf } from './postingPreview';
import type { PostingLine } from './postingPreview';
import type { StaleWhy } from './staleCause';

/** The patch that ran with the update to v0.4.90 (backend/patches). */
export const REST_SAID = 'goodsBackSaid425';

/** A request, alone or in a batch. */
export interface AskedToBill {
  status: string;
  action: string;
  schemaName: string;
  name: string;
  decidedAt: string | null;
  /** What it posted when it was asked for. */
  posting?: PostingLine[] | null;
  /**
   * Asked by the gate, while the document posts, and once what it posts was
   * found to be the same.
   */
  isPosting?: true;
}

export async function goodsBackSinceStop(
  fyo: Fyo,
  asked: AskedToBill
): Promise<StaleWhy | null> {
  const { status, action, schemaName, name, decidedAt } = asked;
  const { PurchaseInvoice, PurchaseReceipt, PatchRun } = ModelNameEnum;
  if (status !== 'approved' || action !== 'submit' || !decidedAt) return null;
  if (schemaName !== PurchaseInvoice) return null;
  const [row] = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['backReference', 'submitted'],
    filters: { name, cancelled: false },
  })) as { backReference: string | null; submitted: unknown }[];
  const receipt = row?.backReference;
  if (!receipt) return null;
  // While it posts it is marked as posted already, and has no ledger rows yet.
  if (row.submitted)
    if (!asked.isPosting || (await postedAt(fyo, [name])).size) return null;
  const posted = { submitted: true, cancelled: false };
  const namesOf = async (type: string, filters: Record<string, string>) =>
    (
      (await fyo.db.getAllRaw(type, {
        fields: ['name'],
        filters: { ...filters, ...posted },
      })) as { name: string }[]
    ).map((r) => r.name);
  const returns = await namesOf(PurchaseReceipt, { returnAgainst: receipt });
  if (!returns.length) return null;
  const needs = await neededForRest(fyo);
  if (!needs) return null;
  // Its own copy, as versionToPost reads it: never one left in the cache.
  const bill = fyo.doc.getNewDoc(PurchaseInvoice, { name }, false) as Invoice;
  await bill.load();
  const rest = await restWithoutLeftOff(bill);
  if (!rest) return null;

  // A household's VAT can go to other accounts then. That is another refusal,
  // which names the amounts; this one says that nothing else is different.
  if (asked.posting && !asked.isPosting) {
    const now = await postingOf(bill).catch(() => null);
    if (!now || postingDifference(asked.posting, now, String)) return null;
  }

  const bills = await namesOf(PurchaseInvoice, { backReference: receipt });
  const times = await postedAt(fyo, [...returns, ...bills]);
  // One dated after now is from a clock that was ahead: every new approval
  // would be before it, so the owner would be asked again and again.
  const now = Date.now();
  if ([...times.values()].some((at) => Date.parse(at) > now)) return null;
  const [update] = (await fyo.db.getAllRaw(PatchRun, {
    fields: ['created'],
    filters: { name: REST_SAID },
  })) as { created?: string | null }[];
  const than = Date.parse(decidedAt);
  const isUpdated = Date.parse(String(update?.created ?? '')) > than;
  if (!isUpdated && (await restWithoutLeftOff(bill, decidedAt))) return null;

  const by = returns.filter((x) => Date.parse(times.get(x) ?? '') > than);
  const toCome = new Map<string, number>();
  for (const [i, l] of (bill.items ?? []).entries())
    if (rest[i])
      toCome.set(
        String(l.item),
        Math.round(((toCome.get(String(l.item)) ?? 0) + rest[i]) * 1e6) / 1e6
      );
  return {
    cause: by.length
      ? 'REST_COUNTED_SINCE'
      : isUpdated
      ? 'REST_COUNTED_UPDATED'
      : 'REST_COUNTED_MOVED',
    rest: {
      by: by.sort(),
      goods: [...toCome].map(([item, units]) => ({ item, units })),
      needs,
      // One from long ago holds no amounts to compare.
      ...(asked.posting ? { isSame: true } : {}),
    },
  };
}
