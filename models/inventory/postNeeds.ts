/**
 * Which release of Pacioli a purchase document needs once it is posted: an
 * older one would read what it posts another way (models/needVersion.ts). The
 * posting marks the file by it, and its approval says so before.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { PurchaseInvoice } from 'models/baseModels/PurchaseInvoice/PurchaseInvoice';
import {
  alreadyNeeds,
  BY_NOTES_NEED,
  BY_PRICE_NEED,
  ENTERED_PRICE_NEED,
  FOREIGN_BILL_NEED,
  INSTEAD_NEED,
  LAST_NEED,
  LEFT_OFF_NEED,
  NOTE_WAITS_NEED,
  OFF_BILL_NEED,
  STOCK_REST_NEED,
} from 'models/needVersion';
import { RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { restWithoutLeftOff } from './leftOffBill';
import { isByPlace, isHeld, isToldByNotes, noteSwaps } from './noteSwaps';
import { noteBackParts } from './receiptBilling';
import { ReceiptDiscountPart, receiptDiscountParts } from './receiptDiscount';
import type { Transfer } from './Transfer';
import type { LineValues } from './valuation';

/** Of a goods receipt or a goods return, by what its lines post. */
export const needsOfLines = (values: LineValues[]): string[] => [
  ...(values.some((v) => v.rest) ? [STOCK_REST_NEED] : []),
  ...(values.some((v) => v.needsNewer) ? [OFF_BILL_NEED] : []),
  ...(values.some((v) => v.isHeld) ? [NOTE_WAITS_NEED] : []),
  ...(values.some((v) => v.byNotes) ? [BY_NOTES_NEED] : []),
  ...(values.some((v) => v.isInstead) ? [INSTEAD_NEED] : []),
];

/** What a bill or a debit note posts for its goods, kept on `doc` until then. */
export async function workOutParts(doc: PurchaseInvoice): Promise<void> {
  doc._receiptParts = await receiptDiscountParts(doc);
  doc._noteParts = await noteBackParts(doc);
  doc._noteSwaps = await noteSwaps(doc);
  doc._restOfLines = await restWithoutLeftOff(doc);
}

/** Of a bill or a debit note, after its parts were worked out. */
export const needsOfInvoice = (
  doc: PurchaseInvoice,
  parts: ReceiptDiscountPart[]
): string[] => [
  ...(isHeld(doc) ? [NOTE_WAITS_NEED] : []),
  ...(isToldByNotes(doc) ? [BY_NOTES_NEED] : []),
  ...(parts.some((p) => p.byPrice || p.vatByLine) ? [BY_PRICE_NEED] : []),
  ...(isByPlace(doc) ? [INSTEAD_NEED] : []),
  // Issue 434: an older one finds no price for a bill in dollars, and reads its goods as
  // if their VAT or discount had stayed where it was.
  ...(doc.isMultiCurrency && parts.length ? [FOREIGN_BILL_NEED] : []),
  // Issue 437: found while the parts are worked out (receiptDiscount.ts).
  ...(doc._isPricedAsEntered ? [ENTERED_PRICE_NEED] : []),
  // Issue 425: an older one counts the rest of this bill another way.
  ...(doc._restOfLines ? [LEFT_OFF_NEED] : []),
];

/**
 * The release that a draft needs once it is posted, where the file doesn't
 * need it yet. Null when it changes nothing, or can't be posted as it is.
 */
export async function versionToPost(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string }
): Promise<string | null> {
  const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
  if (schemaName !== PurchaseInvoice && schemaName !== PurchaseReceipt)
    return null;
  // Nothing newer is to be told.
  if (await alreadyNeeds(fyo, posted(LAST_NEED))) return null;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['returnAgainst', 'backReference'],
    filters: { name, submitted: false, cancelled: false },
  })) as Record<string, string | null>[];
  if (!row?.returnAgainst && !row?.backReference) return null;
  // Its own copy, never in the document cache (`getDoc` puts one there also with
  // `skipDocumentCache`): once it is posted, what is read after it would find
  // this draft instead.
  const doc = fyo.doc.getNewDoc(schemaName, { name }, false);
  await doc.load();
  let needs: string[];
  if (schemaName === PurchaseReceipt)
    needs = needsOfLines(await (doc as Transfer).lineValues());
  else {
    const bill = doc as PurchaseInvoice;
    await workOutParts(bill);
    needs = needsOfInvoice(bill, bill._receiptParts ?? []);
  }
  const last = needs.reduce((a, b) => (Version.gt(b, a) ? b : a), '0.0.0');
  return (await alreadyNeeds(fyo, posted(last))) ? null : posted(last);
}

/** Issue 425: what a bill's rest makes the file need; null when it does already. */
export async function neededForRest(fyo: Fyo): Promise<string | null> {
  const needs = posted(LEFT_OFF_NEED);
  return (await alreadyNeeds(fyo, needs)) ? null : needs;
}

/** Before the release is numbered, this very version (needVersion.ts). */
const posted = (release: string) =>
  Version.gt(release, RUNNING) ? RUNNING : release;
