/**
 * Issue 458: Vietnam's 8 % VAT rate after its last day. An approved sale at
 * 8 % whose order moved after the approval, so that the rate had ended for
 * goods on it by the day that counts now.
 *
 * What is signed has no shipments in it, and the page's note about the rate
 * (vatCut.ts `vatCutNote`) is what the approver goes by. So posting asks once
 * more when that note says "ended" now, and something that it is read from
 * (`saleDayDocuments`) was posted, changed or cancelled after the approval: a
 * shipment, another invoice of the order, or the order. The new request's page
 * says which lines and days, and once it is approved it posts: 8 % can still
 * be right.
 *
 * - A shipment in the same batch counts too: the page is read before it is
 *   posted. Such a batch is refused when it is approved, and the sale is asked
 *   for by itself after its shipment. The batch's invoices don't count: as
 *   drafts they were in the note already.
 * - Nothing here is stored or signed, and it lets nothing through. So two
 *   things aren't seen: a draft invoice that was deleted since, which matters
 *   only for an order that is closed or billed beyond (units by a stated day
 *   go by what is billed then); and an approval given after the shipment on a
 *   page from before it, by a program that sends no mark (notesShown.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { saleDayDocuments } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';
import { AskedToPay, isLater } from './lessLeft';
import { StaleWhy, whyFields, whyWords } from './staleCause';
import { vatCutNote } from './vatCut';

type Row = Record<string, unknown>;

/** The other documents of the batch that was approved (`id`), if it is one. */
async function together(fyo: Fyo, id: string): Promise<Set<string>> {
  const rows = id.startsWith('APB-')
    ? ((await fyo.db.getAllRaw('AgentApprovalBatchItem', {
        fields: ['referenceName', 'referenceType'],
        filters: { batch: id },
      })) as Row[])
    : [];
  return new Set(
    rows
      .filter((r) => r.referenceType === ModelNameEnum.SalesInvoice)
      .map((r) => String(r.referenceName))
  );
}

/** Whether what the note is read from was posted, changed or cancelled. */
async function hasMoved(
  fyo: Fyo,
  sale: Doc,
  { id, since }: { id: string; since: string }
): Promise<boolean> {
  const { shipments, invoices, orders } = await saleDayDocuments(sale);
  const own = await together(fyo, id);
  for (const [schemaName, names, ledger] of [
    [ModelNameEnum.Shipment, shipments, ModelNameEnum.StockLedgerEntry],
    [
      ModelNameEnum.SalesInvoice,
      invoices.filter((name) => !own.has(name)),
      ModelNameEnum.AccountingLedgerEntry,
    ],
  ] as const) {
    if (!names.length) continue;
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'modified', 'submitted', 'cancelled'],
      filters: { name: ['in', names] } as never,
    })) as Row[];
    const isDraft = (r: Row) => !Number(r.submitted) && !Number(r.cancelled);
    // A shipment that is a draft isn't in the note.
    const counts = (r: Row) =>
      !!Number(r.cancelled) ||
      (isDraft(r) && schemaName === ModelNameEnum.SalesInvoice);
    if (rows.some((r) => counts(r) && isLater(r.modified, since))) return true;
    const live = rows.filter((r) => !counts(r) && !isDraft(r));
    if (!live.length) continue;
    // Written when it is posted; the draft can be older than the approval.
    const posted = (await fyo.db.getAllRaw(ledger, {
      fields: ['created'],
      filters: {
        referenceType: schemaName,
        referenceName: ['in', live.map((r) => String(r.name))],
      } as never,
    })) as Row[];
    if (posted.some((row) => isLater(row.created, since))) return true;
  }
  if (!orders.length) return false;
  const changed = (await fyo.db.getAllRaw(ModelNameEnum.SalesOrder, {
    fields: ['modified'],
    filters: { name: ['in', orders] } as never,
  })) as Row[];
  return changed.some((row) => isLater(row.modified, since));
}

/** Why an approved sale has to be asked for again, or null. */
export async function shippedSinceStop(
  fyo: Fyo,
  asked: AskedToPay
): Promise<StaleWhy | null> {
  const { status, action, schemaName, name, decidedAt } = asked;
  if (
    status !== 'approved' ||
    action !== 'submit' ||
    schemaName !== ModelNameEnum.SalesInvoice ||
    !decidedAt ||
    !isVietnamCompany(fyo) ||
    !(await fyo.db.exists(schemaName, name))
  )
    return null;
  // A copy of its own: getDoc puts what it loads in the cache, in the place of
  // the invoice that is being posted.
  const sale = fyo.doc.getNewDoc(schemaName, { name }, false);
  await sale.load();
  const note = sale.submitted ? null : await vatCutNote(sale);
  if (!note?.ended) return null;
  return (await hasMoved(fyo, sale, { id: asked.id, since: decidedAt }))
    ? { cause: 'SHIPPED_AFTER_CUT', note: note.message }
    : null;
}

/** The posting's refusal. */
export const shippedSinceError = (
  why: StaleWhy,
  of: { schemaName: string; name: string },
  /** "Approval APR-0001". */
  what: string,
  posting: {
    by: 'agent' | 'person' | { till: string };
    details: Record<string, unknown>;
  }
) =>
  new AgentToolError(
    'APPROVAL_STALE',
    `Nothing was posted. ${of.schemaName} ${of.name} (${what}): ${whyWords(
      why
    )}. ${why.note ?? ''} ${
      posting.by === 'agent'
        ? 'Tell the Human, and correct the draft if 8% is wrong for goods on it (update_draft_invoice). Then, or if the Human says that 8% is right, ask for approval of it by itself (request_approval), once its shipments are posted'
        : 'If 8% is wrong for goods on it, the draft has to be corrected first. Then, or if 8% is right, ask for approval of it by itself, once its shipments are posted'
    }: once it is approved it posts.`,
    { ...posting.details, ...whyFields(why) }
  );
