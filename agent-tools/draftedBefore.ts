/**
 * Issue 379: a debit note and a goods return for goods at two prices ask, on
 * the draft and the approval of either, whether they are the same goods. One
 * drafted before this file was updated can have been approved without that
 * question, and earlier versions mostly refused to post the second one. So it
 * isn't posted while the question stands: drafted again, it asks. What was
 * approved, and what an approval covers, stays as it is.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { NOTE_WAITS_NEED } from 'models/needVersion';
import { ModelNameEnum } from 'models/types';
import { otherGoodsBack } from './otherGoodsBack';
import { aloneBefore } from './worthAlone';

/** The patch whose run is the update's time (backend/patches/index.ts). */
export const OTHER_GOODS_ASKED = 'otherGoodsAsked379';
/** Issue 380: the same, for a value that stays where no goods are. */
export const WORTH_ALONE_SAID = 'worthAloneSaid380';
export const DRAFTED_BEFORE = 'DRAFTED_BEFORE_IT_ASKED';

const timeOf = async (fyo: Fyo, schemaName: string, name: string) => {
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['created'],
    filters: { name },
  })) as { created?: string | null }[];
  return Date.parse(String(row?.created ?? ''));
};

/** Why such a draft isn't posted, without the last full stop, or null. */
export async function draftedBefore(doc: Doc): Promise<string | null> {
  const { schemaName, fyo } = doc;
  const isIts =
    schemaName === ModelNameEnum.PurchaseInvoice ||
    schemaName === ModelNameEnum.PurchaseReceipt;
  if (!isIts || !doc.returnAgainst || doc.submitted || doc.cancelled)
    return null;
  if (schemaName === ModelNameEnum.PurchaseReceipt) {
    const said = await timeOf(fyo, ModelNameEnum.PatchRun, WORTH_ALONE_SAID);
    const why = await aloneBefore(doc, said);
    if (why) return why;
  }
  const updated = await timeOf(fyo, ModelNameEnum.PatchRun, OTHER_GOODS_ASKED);
  const made = await timeOf(fyo, schemaName, String(doc.name));
  // A file without that record, whose patches didn't run, refuses nothing: a
  // choice, as every file opened by this version has it. A draft that isn't
  // stored yet isn't old either. Both times are this computer's clock.
  if (!(made < updated)) return null;
  const other = await otherGoodsBack(doc);
  if (!other) return null;
  const isNote = schemaName === ModelNameEnum.PurchaseInvoice;
  return `${other.names.join(', ')} ${
    other.names.length > 1 ? 'are' : 'is'
  } for goods of the same receipt at another price. This draft was made before the update to v${NOTE_WAITS_NEED}, which is when Pacioli began to ask whether they are the same goods, so it isn't posted. Ask the Human that question. Then discard it (discard_draft; if an approval holds it, call submit_document or submit_batch first: that is refused, and the draft can go) and draft it again with the same lines${
    isNote ? ", date and supplier's number" : ' and date'
  }, which discard_draft's \`snapshot\` has (${
    isNote ? 'create_draft_credit_note' : 'draft_stock_return'
  }): its approval asks`;
}
