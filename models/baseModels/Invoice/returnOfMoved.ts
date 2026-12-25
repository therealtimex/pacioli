/**
 * Issue 384: a return of an invoice whose lines a version up to 0.4.57
 * changed after it had posted would go by the changed lines.
 *
 * - While the owner can put them back, it is refused, and says so: also one of
 *   everything, except at the till.
 * - Where nobody can, one that returns all that is left passes only if it and
 *   the returns before it give back exactly what the invoice charged.
 * - On any other invoice returns that don't add up are no error: someone may
 *   give back less on purpose. The approval says both sums (`allGivenBack`).
 * - A part where nobody can put them back is allowed: whoever approves it
 *   reads what was charged (`chargedFor`). Not at the till, where the money is
 *   handed over at once: all that is left goes back there in one return.
 */
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { getPostingGate } from 'models/posting/gate';
import type { Money } from 'pesa';
import { movedInvoice, putBackBefore } from './approvedLines';
import type { MovedLine } from './approvedLines';
import type { Invoice } from './Invoice';
import { allTogether } from './returnLimit';

export class MovedLinesError extends ValidationError {
  constructor(
    message: string,
    /** Whose lines: the owner puts them back. */
    readonly invoice: string,
    readonly lines: MovedLine[],
    readonly canPutBack = true
  ) {
    super(message);
  }
}

/** A return of all that is left that doesn't come to the invoice's total. */
export class ReturnNotExactError extends ValidationError {}

const originalOf = async (ret: Invoice) =>
  (await ret.fyo.doc.getDoc(ret.schemaName, ret.returnAgainst)) as Invoice;

export async function assertLinesAsApproved(ret: Invoice): Promise<void> {
  if (!ret.isReturn || !ret.returnAgainst || ret.keepsStoredAmounts) return;
  const original = await originalOf(ret);
  if (!original.submitted) return;
  // The till checks a return before it pays it out. One that an earlier
  // version paid out by the changed lines posts as it is, or its session
  // would never close; the approval says what was charged (returnNote.ts).
  if (await isPaidOut(ret)) return;
  const { at } = await putBackBefore(original);
  // Drafted by the changed lines: it still has their price.
  if (at && ret.created && new Date(ret.created as Date) < at)
    throw new ValidationError(
      ret.fyo
        .t`This return was made before the lines of ${original.name!} were put back, so it may give back a wrong amount. Delete this draft and make the return again.`
    );
  const lines = await movedLinesTaken(ret, original);
  const all = await allTogether(ret, original);
  // A return of everything gives back the right sum, but a part of it can post
  // on the discount account, as the changed line's discount isn't the one
  // charged. Not refused at the till: the sum is right and the customer waits.
  if (all?.exact && (ret.tillSession || !lines.length)) {
    await assertNothingBelowZero(ret, original);
    return;
  }
  if (
    lines.length &&
    (await getPostingGate(ret.fyo)?.canPutLinesBack?.(original))
  )
    throw new MovedLinesError(
      await putBackWords(ret, original, lines),
      original.name!,
      lines
    );
  if (all) await assertNothingBelowZero(ret, original);
  if (all?.exact) return;
  const charged = lines.length > 0 || !!(await chargedFor(ret));
  // Right in the invoice's currency but not in the books': also after its
  // lines were put back, where a return from before went by the changed ones.
  if (all && (charged || (all.books && (await wasMoved(ret, original)))))
    throw new ReturnNotExactError(await notExactWords(ret, original, all));
  if (!charged) return;
  if (ret.tillSession)
    throw new MovedLinesError(
      ret.fyo
        .t`Don't hand over any money yet, and call the owner. An earlier version of Pacioli changed ${original.name!} after it had posted, and its lines can't be put back, so a part of it can't be returned. All that is left of it can, in one return at the till. What the customer keeps is then a new sale, at today's price. If that isn't what they paid, the owner decides.`,
      original.name!,
      lines,
      false
    );
}

/**
 * A return before this one, by the changed lines, can have given back more VAT,
 * or more of the goods at one tax, than the invoice charged. The rest would
 * then charge that again, on a return, and in another month than the mistake:
 * refused, with the return that is wrong and what is still to be given back.
 */
async function assertNothingBelowZero(ret: Invoice, original: Invoice) {
  if (!(await wasMoved(ret, original))) return;
  const completion = await ret.getReturnCompletion();
  if (!completion) return;
  const { fyo } = ret;
  const none = fyo.pesa(0);
  const before = await original.getSubmittedReturns(ret);
  // A return's amounts are negative; those of a rebate's rate are not.
  const vat = completion.taxes.filter(
    ({ amount, rate }) =>
      !amount.isZero() && amount.isNegative() === Number(rate) < 0
  );
  let wrong = before.filter((doc) =>
    (doc.taxes ?? []).some(({ account, rate }) =>
      vat.some((row) => row.account === account && row.rate === (rate ?? 0))
    )
  );
  if (!vat.length) {
    const goods = new Map<string, Money>();
    for (const [j, item] of (ret.items ?? []).entries()) {
      const net = completion.lineAmounts[j].add(completion.lineDiscounts[j]);
      goods.set(item.tax ?? '', (goods.get(item.tax ?? '') ?? none).add(net));
    }
    const over = [...goods].filter(([, net]) => net.isPositive());
    if (!over.length) return;
    wrong = before.filter((doc) =>
      doc.items!.some((row) => over.some(([tax]) => tax === (row.tax ?? '')))
    );
  }
  if (!wrong.length) wrong = before;
  const { t } = fyo;
  const names = wrong.map((doc) => doc.name!).join(', ');
  const money = (amount: Money) =>
    fyo.format(amount, ret.fieldMap.grandTotal, ret);
  const given = before.reduce(
    (sum, doc) => sum.add((doc.grandTotal ?? none).abs()),
    none
  );
  const open = money((original.grandTotal ?? none).abs().sub(given));
  const tooMuch = money(vat.reduce((sum, r) => sum.add(r.amount.abs()), none));
  const begin = vat.length
    ? t`This return takes all that is left of ${original.name!}, but ${names} gave back ${tooMuch} more VAT than was charged. ${open} is still to be given back.`
    : t`This return takes all that is left of ${original.name!}, but ${names} gave back more than was charged for its goods. ${open} is still to be given back.`;
  if ([ret, ...before].some((doc) => doc.tillSession))
    throw new ReturnNotExactError(
      t`${begin} Don't give anything back yet: ask your accountant how to record it.`
    );
  throw new ReturnNotExactError(
    t`${begin} If ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, ask your accountant first how to give it back. Otherwise cancel it, then return all of these goods in one return.`
  );
}

/** Whether the till saved `ret` with this total: that money is paid out. */
async function isPaidOut(ret: Invoice): Promise<boolean> {
  if (!ret.tillSession || !ret.inserted) return false;
  const [row] = (await ret.fyo.db.getAllRaw(ret.schemaName, {
    fields: ['grandTotal', 'tillSession'],
    filters: { name: ret.name! },
  })) as { grandTotal: string; tillSession: string | null }[];
  return (
    row?.tillSession === ret.tillSession &&
    ret.fyo.pesa(row.grandTotal).eq(ret.grandTotal ?? 0)
  );
}

/** Whether a return of it that the till paid out hasn't posted yet. */
export async function waitsForTill(original: Invoice): Promise<boolean> {
  // A bill has no till.
  if (!original.isSales) return false;
  const rows = (await original.fyo.db.getAllRaw(original.schemaName, {
    fields: ['tillSession'],
    filters: {
      returnAgainst: original.name!,
      submitted: false,
      cancelled: false,
    },
  })) as { tillSession: string | null }[];
  return rows.some(({ tillSession }) => tillSession);
}

/** The lines `ret` takes whose price, discount or tax isn't as approved. */
async function movedLinesTaken(ret: Invoice, original: Invoice) {
  const moved = await movedInvoice(original);
  if (!moved || typeof moved === 'string' || !moved.money) return [];
  const takes = await ret.getReturnTakes(original);
  const taken = new Set(takes.flat().map(({ line }) => line));
  return moved.lines.filter(
    ({ at, field }) =>
      taken.has(at) && field !== 'description' && field !== 'pricingRule'
  );
}

/**
 * Whether the invoice's lines are changed for what `ret` takes, or a return
 * from before the owner put them back went by the changed ones.
 */
export async function wasMoved(
  ret: Invoice,
  original: Invoice
): Promise<boolean> {
  if (await chargedFor(ret)) return true;
  const { notes } = await putBackBefore(original);
  const others = await original.getSubmittedReturns(ret);
  return others.some((doc) => notes.has(doc.name!));
}

/**
 * Whether `note`, a posted return, went by the changed lines: it stood before
 * the owner put them back, or they are still changed. Its price, discount or
 * tax can then differ from the invoice's, and nobody chose that.
 */
export async function wentByMovedLines(
  note: Invoice,
  original: Invoice
): Promise<boolean> {
  const { notes } = await putBackBefore(original);
  if (notes.has(note.name!)) return true;
  const moved = await movedInvoice(original);
  return !!moved && typeof moved !== 'string' && moved.money;
}

/**
 * Whether `ret` returns all that is left of an invoice whose lines are
 * changed, and with the returns before it gives back exactly what was charged.
 * Its lines then say what was paid, not what the invoice's changed ones say;
 * and issue 192's limit, which goes by those and by the earlier returns'
 * shares, doesn't hold for it (returnLimit.ts).
 *
 * Only while the lines are changed, or after a return from before the owner
 * put them back. On any other invoice what an earlier return didn't give back
 * was somebody's choice, and stays so.
 */
export async function returnsMovedExactly(ret: Invoice): Promise<boolean> {
  const original = await originalOf(ret);
  return (
    !!(await allTogether(ret, original))?.exact &&
    (await wasMoved(ret, original))
  );
}

/**
 * Why a return that didn't come out as asked for can't be made, where its
 * invoice's lines are changed: whoever puts them back, else the way that is
 * left. Null for any other invoice.
 */
export async function movedLinesFirst(
  ret: Invoice
): Promise<{ message: string; canPutBack: boolean } | null> {
  const original = await originalOf(ret);
  const lines = await movedLinesTaken(ret, original);
  if (
    lines.length &&
    (await getPostingGate(ret.fyo)?.canPutLinesBack?.(original))
  )
    return {
      message: await putBackWords(ret, original, lines),
      canPutBack: true,
    };
  if (!lines.length && !(await chargedFor(ret))) return null;
  return {
    message: ret.fyo
      .t`An earlier version of Pacioli changed the lines of ${original.name!} after it had posted, and they can't be put back. Return all that is left of it in one return, then make a new invoice for what is kept, at the price, discount and tax that were charged. If an e-invoice was issued, ask your accountant first.`,
    canPutBack: false,
  };
}

/**
 * Where `ret` takes all that is left: what it and the returns before it give
 * back, and the invoice's total.
 */
export async function allGivenBack(
  ret: Invoice
): Promise<{ given: Money; total: Money } | null> {
  if (!ret.isReturn || !ret.returnAgainst || !ret.items?.length) return null;
  const original = await originalOf(ret);
  if (!original.submitted) return null;
  return allTogether(ret, original);
}

async function putBackWords(
  ret: Invoice,
  original: Invoice,
  lines: MovedLine[]
): Promise<string> {
  const { t } = ret.fyo;
  const sale = original.name!;
  const items = [...new Set(lines.map(({ item }) => item))].join(', ');
  const begin = t`An earlier version of Pacioli changed ${sale} after it had posted: its line for ${items} no longer says what was charged, so this return would give back a wrong amount.`;
  const then = (await waitsForTill(original))
    ? t`The till has paid out a return of ${sale} that hasn't posted: close that session and approve it first. Then the owner puts the line back on the page Changed invoices, and the return is made again.`
    : t`The owner puts it back on the page Changed invoices. Then make the return again.`;
  return ret.tillSession
    ? t`Don't hand over any money yet, and call the owner. ${begin} ${then}`
    : t`${begin} ${then}`;
}

async function notExactWords(
  ret: Invoice,
  original: Invoice,
  all: NonNullable<Awaited<ReturnType<typeof allTogether>>>
): Promise<string> {
  const { t } = ret.fyo;
  // The books' sums where the invoice's own agree.
  const { given, total } = all.books ?? all;
  const money = (amount: Money) =>
    all.books
      ? ret.fyo.format(amount, 'Currency')
      : ret.fyo.format(amount, ret.fieldMap.grandTotal, ret);
  const before = await original.getSubmittedReturns(ret);
  const begin = t`This return takes all that is left of ${original.name!}. With the returns before it, ${money(
    given
  )} would be given back, but ${money(total)} was charged.`;
  // At the till, or after it: what was paid out there can't be cancelled.
  if (!before.length || [ret, ...before].some((doc) => doc.tillSession))
    return t`${begin} Don't give anything back yet: ask your accountant how to record it.`;
  const names = before.map((doc) => doc.name!).join(', ');
  return t`${begin} If ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, ask your accountant first. Otherwise cancel it, then return all of these goods in one return.`;
}

/** Why `ret` can't be saved, approved or posted as it is; null when it can. */
export async function movedLinesRefusal(ret: Invoice): Promise<string | null> {
  try {
    await assertLinesAsApproved(ret);
    return null;
  } catch (error) {
    if (error instanceof ValidationError) return error.message;
    throw error;
  }
}

/**
 * What was charged for the goods `ret` takes, before discount and tax, where
 * a line of the invoice says something else (a line's amount is its price
 * times its quantity, as InvoiceItem works it out): by what posted, so also for one
 * that posted without an approval. Null when its lines are right.
 */
export async function chargedFor(ret: Invoice): Promise<Money | null> {
  if (!ret.isReturn || !ret.returnAgainst || !ret.items?.length) return null;
  const original = await originalOf(ret);
  let sum = ret.fyo.pesa(0);
  let moved = (await movedLinesTaken(ret, original)).length > 0;
  for (const { line, quantity } of (
    await ret.getReturnTakes(original)
  ).flat()) {
    const its = original.items![line];
    const units = Math.abs(Number(its.quantity ?? 0));
    if (!units) return null;
    const amount = (its.amount ?? ret.fyo.pesa(0)).abs();
    const says = original.roundToMinorUnit(
      (its.rate ?? ret.fyo.pesa(0)).abs().mul(units)
    );
    // Before amounts were rounded, a line's was stored as it came out.
    if (!says.eq(original.roundToMinorUnit(amount))) moved = true;
    sum = sum.add(amount.mul(quantity / units));
  }
  return moved ? original.roundToMinorUnit(sum) : null;
}
