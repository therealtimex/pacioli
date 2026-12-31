/**
 * Issue 480: the refusal to cancel a production, or a transfer of goods made,
 * while a goods return has a value on them (madeStays.ts). It names steps only
 * where all of them can be finished (cancelOrder.ts); else the accountant.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { hasLostDiscount } from './billDiscount';
import { cancelOrder } from './cancelOrder';
import type { CancelStep } from './cancelOrder';
import { onMadeGoods, takenSince } from './madeStays';
import { LaterGoodsError } from './noteSwaps';
import { sourceOf } from './valuation';

const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;

const kindOf = (s: CancelStep) =>
  s.schemaName === (PurchaseReceipt as string)
    ? 'goods return'
    : s.isReturn
    ? 'debit note'
    : 'purchase invoice';
const named = (s: CancelStep) => `${kindOf(s)} ${s.name} (${s.date})`;
/**
 * How `step` is entered again: linked to what then stands. `last`: the one
 * entered just before it.
 */
function enterAgain(
  step: CancelStep,
  from: string,
  /** The debit note that a goods return was drafted for, if any. */
  note: string,
  steps: CancelStep[],
  last: string
): string {
  const isGone = (invoice: string) =>
    steps.some(
      (s) => s.schemaName === (PurchaseInvoice as string) && s.name === invoice
    );
  const what = `${kindOf(step)} ${step.name}`;
  const enter = `${steps.length === 1 ? 'Re-enter only' : 'Re-enter'} ${what}`;
  if (step.schemaName === (PurchaseInvoice as string)) {
    if (!step.isReturn) return `${enter} against receipt ${from}.`;
    if (!isGone(from)) return `${enter} against bill ${from}.`;
    const bill = last === from ? 'you just entered' : `that replaces ${from}`;
    return `Re-create ${what} against the bill ${bill}.`;
  }
  if (!note) return `${enter} against receipt ${from}.`;
  if (!isGone(note))
    return `${enter} for debit note ${note}, against receipt ${from}.`;
  const its =
    last === note ? 'that new debit note' : `the one that replaces ${note}`;
  return `Use ${its} to draft the goods return replacing ${step.name} for receipt ${from}.`;
}

const DONT = "Don't cancel anything. Ask your accountant";
const FIRST = `${DONT} to check these documents first.`;

export async function assertMadeCancel(doc: Doc): Promise<void> {
  const first = await onMadeGoods(doc);
  if (!first.length) return;
  const name = String(doc.name);
  const sources = first.map((d) => d.name);
  const why = `Pacioli can't cancel ${name} while ${
    sources.length === 1
      ? `${sources[0]} is still posted. It`
      : `these documents are still posted: ${sources.join(', ')}. They`
  } changed the value of the finished goods. Nothing was cancelled.`;
  const refuse = (words: string) => new LaterGoodsError(`${why} ${words}`, []);
  const order = await cancelOrder(doc);
  if (!('steps' in order)) {
    const at = 'stop' in order ? order.stop : null;
    const reason =
      at?.by === 'closed'
        ? `${at.name} is in a closed period. `
        : at?.by === 'paid'
        ? `Payment${at.words.includes(',') ? 's' : ''} ${at.words} ${
            at.words.includes(',') ? 'are' : 'is'
          } linked to ${at.name}. `
        : at?.by === 'bank'
        ? `${at.name} is matched with a line of a bank statement. `
        : 'draft' in order
        ? `${order.draft.name} is still a draft. `
        : '';
    throw refuse(`${reason}${FIRST}`);
  }
  const { steps } = order;
  // A bill that put its VAT or a discount on the goods made is one as well.
  const isOwn = (s: CancelStep) =>
    s.schemaName === (PurchaseInvoice as string) ||
    (s.schemaName === (PurchaseReceipt as string) && s.isReturn);
  const others = steps.filter((s) => !isOwn(s));
  const taken = others.length
    ? others.map((s) => s.name)
    : await takenSince(
        doc.fyo,
        ((doc.items ?? []) as Doc[]).map((i) => String(i.item)),
        steps,
        new Set([doc, ...steps].map((s) => sourceOf(s.schemaName, s.name!))),
        [doc.name!],
        steps.some((s) => kindOf(s) === 'purchase invoice')
      );
  if (taken.length)
    throw refuse(
      `Later movements of these goods also need checking (${taken.join(
        ', '
      )}). ${DONT} to check what happened to the goods and where their cost was recorded.`
    );
  // Entered again the other way round: each as it was when it was posted, and
  // linked to what then stands in place of a cancelled one.
  const again: string[] = [];
  let last = '';
  for (const step of [...steps].reverse()) {
    const it = await doc.fyo.doc.getDoc(step.schemaName, step.name, {
      skipDocumentCache: true,
    });
    const isReceipt = step.schemaName === (PurchaseReceipt as string);
    if (!isReceipt && (await hasLostDiscount(it)))
      throw refuse(
        `Pacioli can't re-enter the same discount on ${step.name}. ${FIRST}`
      );
    const from = String(
      (step.isReturn ? it.returnAgainst : it.backReference) ?? ''
    );
    const isFromReceipt = isReceipt || !step.isReturn;
    // A bill that wasn't made from one receipt isn't tried: no steps then.
    if (
      !from ||
      !(await doc.fyo.db.exists(
        isFromReceipt ? PurchaseReceipt : PurchaseInvoice,
        from
      ))
    )
      throw refuse(FIRST);
    // A receipt made from a bill hands that bill on to its returns.
    const by = isReceipt ? String(it.backReference ?? '') : '';
    const note =
      by && (await doc.fyo.getValue(PurchaseInvoice, by, 'returnAgainst'))
        ? by
        : '';
    again.push(enterAgain(step, from, note, steps, last));
    last = step.name;
  }
  const one = again.length === 1;
  throw new LaterGoodsError(
    [
      why,
      "If you've filed a tax return for any affected period or already made a correction, ask your accountant before cancelling anything.",
      // Billed goods can be sent back again only for a debit note.
      "Before cancelling anything, check which units sent back to the supplier were billed and whether the supplier credited all of those units. To record the return of billed units again, you'll need a debit note covering them. If any credit is missing or you're unsure, cancel nothing and ask your accountant. If you can't confirm that you can re-enter each return as shown, cancel nothing and ask your accountant first.",
      `Otherwise, first cancel ${steps
        .map(named)
        .join(', then ')}. Then cancel ${name}.`,
      ...again,
      `Use ${
        one ? 'its' : "each document's"
      } original date, lines, quantities, prices, VAT and discounts.`,
    ].join(' '),
    steps.map((s) => ({ schemaName: s.schemaName, name: s.name }))
  );
}
