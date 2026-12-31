/**
 * Issue 480: the refusal to cancel a production, or a transfer of goods made,
 * while a goods return has a value on them (madeStays.ts). It names steps only
 * where all of them can be finished (cancelOrder.ts); else the accountant.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { hasLostDiscount } from './billDiscount';
import { cancelOrder } from './cancelOrder';
import type { CancelStep } from './cancelOrder';
import { creditFirst } from './creditFirst';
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
  last: string,
  isBilled: boolean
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
  if (!note)
    return isBilled
      ? `${enter} for the debit note that covers it, against receipt ${from}.`
      : `${enter} against receipt ${from}.`;
  if (!isGone(note))
    return `${enter} for debit note ${note}, against receipt ${from}.`;
  const its =
    last === note ? 'that new debit note' : `the one that replaces ${note}`;
  return `Use ${its} to draft the goods return replacing ${step.name} for receipt ${from}.`;
}

interface Entered {
  step: CancelStep;
  it: Doc;
  from: string;
  note: string;
}
/** Each item and batch at its price, with its units. */
const goodsOf = (it: Doc) => {
  const units = new Map<string, number>();
  for (const l of (it.items ?? []) as Doc[]) {
    const rate = Number((l.rate as Money).float).toFixed(2);
    const key = [l.item, l.batch ?? '', rate].map(String).join('\u0000');
    units.set(key, (units.get(key) ?? 0) + Math.abs(Number(l.quantity ?? 0)));
  }
  return JSON.stringify([...units].sort());
};
/**
 * A return of billed goods can be entered again only for a debit note. Where
 * its own is among the steps, but was entered after it, that one goes first.
 */
async function notesFirst(
  fyo: Fyo,
  entered: Entered[],
  billed: string[]
): Promise<Entered[]> {
  const out = [...entered];
  for (const back of entered) {
    if (back.note || !billed.includes(back.step.name)) continue;
    for (const own of out.slice(out.indexOf(back) + 1)) {
      const { schemaName, isReturn, name } = own.step;
      if (schemaName !== (PurchaseInvoice as string) || !isReturn) continue;
      const receipt = await fyo.getValue(
        PurchaseInvoice,
        own.from,
        'backReference'
      );
      if (
        receipt !== back.from ||
        out.some((x) => x.note === name) ||
        goodsOf(own.it) !== goodsOf(back.it)
      )
        continue;
      out.splice(out.indexOf(back), 1);
      out.splice(out.indexOf(own) + 1, 0, { ...back, note: name });
      break;
    }
  }
  return out;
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
  const entered: Entered[] = [];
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
    entered.push({ step, it, from, note });
  }
  const refs = steps.map((s) => ({ schemaName: s.schemaName, name: s.name }));
  const credit = await creditFirst(doc.fyo, refs);
  const billed = credit?.names ?? [];
  const again = (await notesFirst(doc.fyo, entered, billed)).map(
    ({ step, from, note }, i, all) =>
      enterAgain(
        step,
        from,
        note,
        steps,
        all[i - 1]?.step.name ?? '',
        billed.includes(step.name)
      )
  );
  const one = again.length === 1;
  throw new LaterGoodsError(
    [
      why,
      // Billed goods can be sent back again only for a debit note.
      credit?.words ??
        "If you've filed a tax return for any affected period or already made a correction, ask your accountant before cancelling anything. If you can't confirm that you can re-enter each return as shown, cancel nothing and ask your accountant first.",
      `Otherwise, first cancel ${steps
        .map(named)
        .join(', then ')}. Then cancel ${name}.`,
      ...again,
      `Use ${
        one ? 'its' : "each document's"
      } original date, lines, quantities, prices, VAT and discounts.`,
    ].join(' '),
    refs
  );
}
