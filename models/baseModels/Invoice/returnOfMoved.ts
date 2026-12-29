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
import { quantityText } from 'models/inventory/quantities';
import {
  approvedTotalOf,
  comesTo,
  ITEM_TABLE,
  movedInvoice,
  putBackBefore,
  takesAsApproved,
} from './approvedLines';
import type { MovedLine, StoredTerms } from './approvedLines';
import { chargedNets } from './chargedNets';
import type { Invoice } from './Invoice';
import { leftoverRefusal, takesAmount } from './leftoverDiscount';
import type { LinkedEntries, LinkedEntry, NotCounted } from './linkedEntries';
import { allTogether, byName, returnOverLimit } from './returnLimit';
import type { AsPosted } from './returnLimit';
import { unclearRefusal } from './unclearInvoice';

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

/** Paid out at the till, and right: it only waits for the lines. */
export class PaidAsApprovedError extends MovedLinesError {}

/** A return of all that is left that doesn't come to the invoice's total. */
export class ReturnNotExactError extends ValidationError {}

/** Issue 388: it would go by a discount that was never charged. */
export class LeftoverDiscountError extends ReturnNotExactError {}

/** Issue 412: what its invoice posted can't be worked out again. */
export class UnclearInvoiceError extends ReturnNotExactError {}

/** What a tool's answer calls it. */
export const returnReasonCode = (error: ReturnNotExactError) =>
  error instanceof UnclearInvoiceError
    ? 'RETURN_UNCLEAR_INVOICE'
    : error instanceof LeftoverDiscountError
    ? 'RETURN_LEFTOVER_DISCOUNT'
    : 'RETURN_NOT_EXACT';

const originalOf = async (ret: Invoice) =>
  (await ret.fyo.doc.getDoc(ret.schemaName, ret.returnAgainst)) as Invoice;

export async function assertLinesAsApproved(ret: Invoice): Promise<void> {
  if (!ret.isReturn || !ret.returnAgainst || ret.keepsStoredAmounts) return;
  const original = await originalOf(ret);
  if (!original.submitted) return;
  await assertAsMoved(ret, original);
  await assertNoLeftover(ret, original);
  // Not one that the till has paid out: a refusal would strand its session.
  if (await isPaidOut(ret)) return;
  const unclear = await unclearRefusal(ret, original);
  if (unclear) throw new UnclearInvoiceError(unclear);
}

/**
 * Issue 388: after issue 384's, which says who puts a line back. Not for one
 * the till has paid out: it posts as it is. Nor for all that is left: its sum
 * is what the invoice still has.
 */
async function assertNoLeftover(ret: Invoice, original: Invoice) {
  if (!original.items?.some(takesAmount) || (await isPaidOut(ret))) return;
  const moved = await movedInvoice(original);
  if (moved && typeof moved === 'object' && moved.money) return;
  if (await allTogether(ret, original)) return;
  const words = await leftoverRefusal(ret, original);
  if (words) throw new LeftoverDiscountError(words);
}

async function assertAsMoved(ret: Invoice, original: Invoice): Promise<void> {
  // The till checks a return before it pays it out. One that an earlier
  // version paid out by the changed lines posts as it is, or its session
  // would never close; the approval says what was charged (returnNote.ts).
  if (await isPaidOut(ret)) {
    const right = await paidAsApproved(ret, original);
    if (right) throw right;
    return;
  }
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
    await assertMakesUpForAll(ret, original);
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
  if (all) await assertMakesUpForAll(ret, original, all.exact);
  if (all?.exact) return;
  // Also where only lines are changed that this return takes nothing of: one
  // before took all of them.
  const charged =
    lines.length > 0 ||
    !!(await chargedFor(ret)) ||
    (!!all && (await linesChanged(original)));
  // Right in the invoice's currency but not in the books': also after its
  // lines were put back, where a return from before went by the changed ones.
  if (all && (charged || (all.books && (await wasMoved(ret, original)))))
    throw new ReturnNotExactError(await notExactWords(ret, original, all));
  if (!charged) return;
  if (ret.tillSession && (lines.length || (await chargedFor(ret))))
    throw new MovedLinesError(
      ret.fyo
        .t`Don't hand over any money yet, and call the owner. An earlier version of Pacioli changed ${original.name!} after it had posted, and its lines can't be put back, so a part of it can't be returned. All that is left of it can, in one return at the till. What the customer keeps is then a new sale, at today's price. If that isn't what they paid, the owner decides.`,
      original.name!,
      lines,
      false
    );
}

/**
 * All that is left has to leave the invoice and its returns at 0, on every
 * account. A return before, by the changed lines, can have made that
 * impossible: it gave back VAT that nobody charged, or a wrong amount for
 * goods that no line is left of. Refused, with the return that is wrong and
 * what is still to be given back. On sales and purchases together: one line
 * may make up for another at the same tax (netsToReturn).
 */
async function assertMakesUpForAll(
  ret: Invoice,
  original: Invoice,
  exact = true
) {
  if (!(await movedAtAll(ret, original))) return;
  const completion = await ret.getReturnCompletion();
  const { fyo } = ret;
  const none = fyo.pesa(0);
  const before = await original.getSubmittedReturns(ret);
  if (!before.length) return;
  // A return's amounts are negative; those of a rebate's rate are not.
  const vat = (completion?.taxes ?? []).filter(
    ({ amount, rate }) =>
      !amount.isZero() && amount.isNegative() === Number(rate) < 0
  );
  // Not worked out as the rest: only what the limit would refuse, whose words
  // look for the mistake in this return.
  const wrongRest = completion
    ? completion.stranded?.isPositive() ||
      (await leavesAccounts(ret, original, before, completion.linked?.counted))
    : !!(await returnOverLimit(ret));
  // Money would stay open. While the lines are changed, notExactWords has both
  // sums. Someone may give back less on purpose: the return as it is filled in
  // comes out then, and the approval has both sums (returnNote.ts).
  const short =
    !exact &&
    !(await linesChanged(original)) &&
    (!!ret._entriesAsIf || !(await comesOut(ret, original, [])));
  const given = before.reduce(
    (sum, doc) => sum.add((doc.grandTotal ?? none).abs()),
    none
  );
  const left = (original.grandTotal ?? none).abs().sub(given);
  if (!vat.length && !wrongRest && !short && !left.isNegative()) return;
  // Those that went by the changed lines, where that is known.
  const went = await wentByMovedLines(original, before);
  const moved = before.filter((doc) => went.has(doc.name!));
  const suspects = moved.length ? moved : before;
  let wrong = suspects.filter((doc) =>
    (doc.taxes ?? []).some(({ account, rate }) =>
      vat.some((row) => row.account === account && row.rate === (rate ?? 0))
    )
  );
  if (!wrong.length) wrong = suspects;
  const { t } = fyo;
  const names = wrong.map((doc) => doc.name!).join(', ');
  const money = (amount: Money) =>
    fyo.format(amount, ret.fieldMap.grandTotal, ret);
  const open = left.isNegative()
    ? t`With the returns before it, ${money(
        left.abs()
      )} more than was charged for all of it has already been given back.`
    : t`${money(left)} is still to be given back.`;
  const tooMuch = money(vat.reduce((sum, r) => sum.add(r.amount.abs()), none));
  const begin = vat.length
    ? t`This return takes all that is left of ${original.name!}, but ${names} gave back ${tooMuch} more VAT than was charged. ${open}`
    : t`This return takes all that is left of ${original.name!}, but ${names} gave back a wrong amount for its goods, and this return can't make up for it. ${open}`;
  // Where the return of the rest would count it (linkedEntries.ts).
  const account =
    vat.length && completion?.linked
      ? await entryThatHelps(ret, original, vat, wrong)
      : null;
  const entry =
    vat.length && completion?.linked
      ? [
          account
            ? t`Your accountant can put that VAT right with a journal entry of ${tooMuch} between ${account} and ${[
                ...new Set(vat.map((row) => row.account)),
              ].join(', ')}, linked to ${names}: this return then counts it.`
            : t`A journal entry for that VAT alone doesn't help here: this return would still be refused. If ${names} can't be cancelled, your accountant records what is left of ${original.name!} instead of this return.`,
          ...completion.linked.not.map(
            ({ name, why }) => `${name} isn't counted: ${WHY_NOT[why]}.`
          ),
        ].join(' ')
      : '';
  if ([ret, ...before].some((doc) => doc.tillSession))
    throw new ReturnNotExactError(
      [
        t`${begin} Don't give anything back yet: ask your accountant how to record it.`,
        entry,
      ]
        .join(' ')
        .trim()
    );
  const way = entry && ` ${entry}`;
  // After the accountant's entry, "Otherwise" would read as "without one".
  const cancel = way
    ? t`If none of that is so, cancel ${names}`
    : wrong.length > 1
    ? t`Otherwise cancel them`
    : t`Otherwise cancel it`;
  throw new ReturnNotExactError(
    wrong.length > 1
      ? t`${begin} If one of ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, don't cancel it: ask your accountant first how to give it back.${way} ${cancel}, then return all of these goods in one return.`
      : t`${begin} If ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, don't cancel it: ask your accountant first how to give it back.${way} ${cancel}, then return all of these goods in one return.`
  );
}

/**
 * Whether the return of all that is left, as it is filled in, passes every
 * check with `entries` as if they had been posted. Tried on a new document.
 */
async function comesOut(
  ret: Invoice,
  original: Invoice,
  entries: LinkedEntry[]
): Promise<boolean> {
  const doc = await original.getReturnDoc(entries);
  if (!doc) return false;
  doc.date = ret.date;
  doc.tillSession = ret.tillSession;
  await doc.runFormulas();
  try {
    doc.validateReturnGivesBack();
    await doc.validateReturnLimit();
    return true;
  } catch (error) {
    if (error instanceof ValidationError) return false;
    throw error;
  }
}

/**
 * The line's account of a journal entry that puts right the VAT that `notes`
 * gave back too much of, so that all that is left can then be returned; null
 * where no such entry does. Tried as if it had been posted: after goods with
 * that tax are all gone, its amount has no line left to go to, and advice that
 * ends in another refusal is worse than none.
 */
async function entryThatHelps(
  ret: Invoice,
  original: Invoice,
  vat: { account: string; amount: Money }[],
  notes: Invoice[]
): Promise<string | null> {
  if (ret._entriesAsIf) return null;
  const none = ret.fyo.pesa(0);
  const taxes = new Map<string, Money>();
  for (const { account, amount } of vat)
    taxes.set(account, (taxes.get(account) ?? none).add(amount));
  const all = [...taxes.values()].reduce((sum, a) => sum.add(a), none);
  const accounts = new Set(original.items!.map((row) => row.account as string));
  for (const account of accounts) {
    const entry = {
      name: '',
      notes: notes.map((note) => note.name!),
      left: new Map([...taxes, [account, all.neg()]]),
    };
    if (await comesOut(ret, original, [entry])) return account;
  }
  return null;
}

const WHY_NOT: Record<NotCounted, string> = {
  otherInvoice:
    'it is linked to another invoice or its return too, and one entry counts for one invoice',
  later: 'its date is after the date of this return',
  otherAccount:
    "it uses an account that is neither one of the invoice's lines nor its VAT",
  otherAmount: "its VAT isn't what was given back too much, or a part of that",
};

/** Whether a line of the invoice is changed, or a return went by one. */
async function movedAtAll(ret: Invoice, original: Invoice): Promise<boolean> {
  if (await linesChanged(original)) return true;
  const { notes } = await putBackBefore(original);
  const others = await original.getSubmittedReturns(ret);
  return others.some((doc) => notes.has(doc.name!));
}

/**
 * Whether the invoice, its returns and `ret` leave something on an account,
 * but for rounding: the lines' accounts together, each other one by itself.
 * Not asked with a till's return: one that waits for its session has no rows.
 * Nor in another currency, where each figure is rounded in both: allTogether
 * has the sums.
 */
async function leavesAccounts(
  ret: Invoice,
  original: Invoice,
  before: Invoice[],
  entries: LinkedEntry[] = []
): Promise<boolean> {
  const { fyo } = ret;
  if (original.isMultiCurrency) return false;
  if ([ret, ...before].some((doc) => doc.tillSession)) return false;
  const { lines, left, most } = await leftOnAccounts(
    ret,
    original,
    before,
    entries
  );
  let together = fyo.pesa(0);
  for (const [account, amount] of left)
    if (lines.has(account)) together = together.add(amount);
    else if (amount.abs().gt(most)) return true;
  return together.abs().gt(most);
}

/**
 * What the invoice, the returns before and `ret` leave on each account once
 * `ret` has posted, the accounts of their lines, and what rounding can leave.
 */
async function leftOnAccounts(
  ret: Invoice,
  original: Invoice,
  before: Invoice[],
  entries: LinkedEntry[]
): Promise<{ lines: Set<string>; left: Map<string, Money>; most: Money }> {
  const { fyo } = ret;
  const lines = new Set(
    [original, ...before, ret].flatMap((doc) =>
      doc.items!.map((item) => item.account as string)
    )
  );
  const left = new Map<string, Money>();
  const add = (account: string, amount: Money) =>
    left.set(account, (left.get(account) ?? fyo.pesa(0)).add(amount));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: ret.schemaName,
      referenceName: ['in', [original, ...before].map((doc) => doc.name!)],
      reverted: false,
    },
  })) as { account: string; debit: string; credit: string }[];
  for (const { account, debit, credit } of rows)
    add(account, fyo.pesa(debit).sub(credit));
  for (const { left: its } of entries)
    for (const [account, amount] of its)
      add(account, original.isSales ? amount.neg() : amount);
  const none = fyo.pesa(0);
  // One that waits for its till session has no rows yet.
  for (const doc of [...before.filter((its) => !its.submitted), ret])
    for (const entry of (await doc.getPosting())?.entries ?? [])
      add(entry.account!, (entry.debit ?? none).sub(entry.credit ?? none));
  const most = ret.minorUnit
    .mul((original.items!.length + 1) * (before.length + 2))
    .mul(original.isMultiCurrency ? ret.exchangeRate ?? 1 : 1);
  return { lines, left, most };
}

export interface Netted {
  /** The returns that gave back a wrong amount. */
  notes: string[];
  /** `from`: what they were wrong for; `to`: what `ret` makes up for it on. */
  pairs: {
    amount: Money;
    from: string;
    to: string;
    /** The two have different taxes: the sales at each are off as well. */
    taxes: boolean;
  }[];
  /** Of the amounts: the invoice's, or the books' where the lines can't tell. */
  inBooks: boolean;
}

/**
 * Where `ret`, the return of all that is left, makes up on one line for what
 * a return before gave back wrong on another (carryOver): the sums are right,
 * and the two lines aren't, which the approval says. By the lines' accounts
 * where nothing says what a changed line charged. Null when none does.
 */
export async function nettedLines(ret: Invoice): Promise<Netted | null> {
  const original = await originalOf(ret);
  if (!(await movedAtAll(ret, original))) return null;
  const before = await original.getSubmittedReturns(ret);
  if (!before.length) return null;
  type Side = { of: string; tax: string; mine: boolean; left: Money };
  const sides: Side[] = [];
  const nets = await chargedNets(original);
  const inBooks = !nets && (await linesChanged(original));
  const taxed = new Set(original.items!.map((item) => item.tax ?? '')).size > 1;
  let most: Money;
  if (inBooks) {
    const its = await leftOnAccounts(
      ret,
      original,
      before,
      (await entriesLinked(ret))?.counted ?? []
    );
    most = its.most;
    for (const of of [...its.lines].sort())
      sides.push({
        of,
        tax: '',
        mine: ret.items!.some(({ account }) => account === of),
        left: its.left.get(of) ?? ret.fyo.pesa(0),
      });
  } else {
    most = ret.minorUnit.mul(before.length + 2);
    const left = (nets ?? (await original.postedBases())).map((net) =>
      net.abs()
    );
    const mine = new Set<number>();
    const docs = [...before, ret];
    for (const [at, doc] of docs.entries()) {
      const bases = await doc.postedBases();
      const takes = await doc.getReturnTakes(original, docs.slice(0, at));
      for (const [j, list] of takes.entries())
        for (const { line, quantity } of list) {
          if (doc === ret) mine.add(line);
          const units = Math.abs(doc.items![j].quantity ?? 0);
          // A line above zero charges: it takes nothing back.
          left[line] = left[line].add(bases[j].mul(quantity).div(units));
        }
    }
    for (const [line, item] of original.items!.entries())
      sides.push({
        of: `${item.item!} (${item.account!})`,
        tax: item.tax ?? '',
        mine: mine.has(line),
        left: left[line],
      });
  }
  const pairs: Netted['pairs'] = [];
  // With the same tax first, as carryOver does.
  const both = sides.flatMap((a) => sides.map((b) => [a, b] as const));
  const same = both.filter(([a, b]) => a.tax === b.tax);
  for (const [a, b] of [...same, ...both.filter((x) => !same.includes(x))]) {
    if (!a.left.isPositive() || !b.left.isNegative()) continue;
    const amount = a.left.lt(b.left.abs()) ? a.left : b.left.abs();
    if (amount.lte(most)) continue;
    a.left = a.left.sub(amount);
    b.left = b.left.add(amount);
    const [from, to] = a.mine && !b.mine ? [b, a] : [a, b];
    pairs.push({
      amount,
      from: from.of,
      to: to.of,
      taxes: inBooks ? taxed : a.tax !== b.tax,
    });
  }
  if (!pairs.length) return null;
  const { notes } = await putBackBefore(original);
  const wrong = before.filter((doc) => notes.has(doc.name!));
  return {
    notes: (wrong.length ? wrong : before).map((doc) => doc.name!),
    pairs,
    inBooks,
  };
}

/** Whether the till saved `ret` with these goods and total: it is paid out. */
async function isPaidOut(ret: Invoice): Promise<boolean> {
  if (!ret.tillSession || !ret.inserted) return false;
  const [row] = (await ret.fyo.db.getAllRaw(ret.schemaName, {
    fields: ['grandTotal', 'tillSession'],
    filters: { name: ret.name! },
  })) as { grandTotal: string; tillSession: string | null }[];
  if (
    row?.tillSession !== ret.tillSession ||
    !ret.fyo.pesa(row.grandTotal).eq(ret.grandTotal ?? 0)
  )
    return false;
  const goods = (rows: { item?: unknown; quantity?: unknown }[]) =>
    rows
      .map(({ item, quantity }) => `${String(item)} ${Number(quantity)}`)
      .sort()
      .join('\n');
  const stored = (await ret.fyo.db.getAllRaw(ITEM_TABLE[ret.schemaName], {
    fields: ['item', 'quantity'],
    filters: { parent: ret.name! },
  })) as { item: string; quantity: number }[];
  return goods(stored) === goods(ret.items ?? []);
}

/**
 * Whether a return of it that the till paid out, by a changed line, hasn't
 * posted yet: it finds its line by the price, so the line keeps that until
 * then. One paid out by the lines as approved finds it once they are back.
 */
export async function waitsForTill(original: Invoice): Promise<boolean> {
  // A bill has no till.
  if (!original.isSales) return false;
  const { db } = original.fyo;
  const returns = (await db.getAllRaw(original.schemaName, {
    fields: ['name', 'tillSession', 'submitted'],
    filters: { returnAgainst: original.name!, cancelled: false },
  })) as { name: string; tillSession: string | null; submitted: unknown }[];
  const posted = returns.filter((r) => Number(r.submitted));
  const waiting = returns.filter((r) => !Number(r.submitted) && r.tillSession);
  if (!waiting.length) return false;
  const moved = await movedInvoice(original);
  if (!moved || typeof moved === 'string') return true;
  // By what is stored: a loaded return can have worked its rows out again.
  const rows = (await db.getAllRaw(ITEM_TABLE[original.schemaName], {
    fields: [
      ...['parent', 'item', 'account', 'quantity', 'rate', 'tax'],
      ...['itemDiscountAmount', 'itemDiscountPercent'],
    ],
    filters: {
      parent: ['in', [...posted, ...waiting].map(({ name }) => name)],
    },
  })) as (StoredTerms & { parent: string; quantity: unknown })[];
  const right = ({ name }: { name: string }) =>
    rows
      .filter((row) => row.parent === name)
      .every((row) => takesAsApproved(moved, row));
  if (!waiting.every(right)) return true;
  if (posted.every(right)) return false;
  // After a wrong one, what takes the last goods made up for it by the
  // changed lines, and may not once they are back.
  const units = (list: { quantity?: unknown }[]) =>
    list.reduce((sum, row) => sum + Math.abs(Number(row.quantity ?? 0)), 0);
  return units(rows) > units(original.items!) - 1e-9;
}

/**
 * The till paid `ret` out at what was charged, and the invoice's line says
 * less now: it posts once the owner has put the line back. Null where it can
 * post as it is, or where the line can't be put back while it waits.
 */
async function paidAsApproved(ret: Invoice, original: Invoice) {
  const lines = await changedMoney(original);
  if (
    !lines.length ||
    !((await returnOverLimit(ret)) || (await findsNoLine(ret))) ||
    (await waitsForTill(original)) ||
    !(await getPostingGate(ret.fyo)?.canPutLinesBack?.(original))
  )
    return null;
  const items = [...new Set(lines.map(({ item }) => item))].join(', ');
  return new PaidAsApprovedError(
    ret.fyo
      .t`An earlier version of Pacioli changed ${original.name!} after it had posted: its line for ${items} no longer says what was charged. The till's return ${ret.name!} gave back the right amount, but it can't post until that line is put back. The owner does that on the page Changed invoices. ${ret.name!} stays as it is, and no money is paid again.`,
    original.name!,
    lines
  );
}

/** The lines `ret` takes whose price, discount or tax isn't as approved. */
async function movedLinesTaken(
  ret: Invoice,
  original: Invoice,
  /** Its other returns, where they are known. */
  others?: Invoice[]
) {
  const moved = await movedInvoice(original);
  if (!moved || typeof moved === 'string' || !moved.money) return [];
  const takes = await ret.getReturnTakes(original, others);
  const taken = new Set(takes.flat().map(({ line }) => line));
  return moneyOf(moved.lines).filter(({ at }) => taken.has(at));
}

const moneyOf = (lines: MovedLine[]) =>
  lines.filter(
    ({ field }) => field !== 'description' && field !== 'pricingRule'
  );

/** What is changed of the lines' prices, discounts and taxes. */
async function changedMoney(original: Invoice): Promise<MovedLine[]> {
  const moved = await movedInvoice(original);
  return moved && typeof moved !== 'string' ? moneyOf(moved.lines) : [];
}

/**
 * Whether the invoice's lines are changed for what `ret` takes, or a return
 * from before the owner put them back went by the changed ones.
 */
export async function wasMoved(
  ret: Invoice,
  original: Invoice,
  asPosted?: AsPosted
): Promise<boolean> {
  if (await chargedFor(ret, asPosted)) return true;
  const { notes } = await putBackBefore(original);
  const others = asPosted
    ? asPosted.filter((doc) => doc.name !== ret.name)
    : await original.getSubmittedReturns(ret);
  return others.some((doc) => notes.has(doc.name!));
}

/**
 * Those of `returns`, posted ones, that went by the changed lines: they stood
 * before the owner put them back, or the lines are still changed. Their price,
 * discount or tax can then differ from the invoice's, and nobody chose that.
 * Read once for all of them: every posting of a return asks.
 */
export async function wentByMovedLines(
  original: Invoice,
  returns: Invoice[]
): Promise<Set<string>> {
  if (!returns.length) return new Set();
  const names = returns.map((doc) => doc.name!);
  if (await linesChanged(original)) return new Set(names);
  const { notes } = await putBackBefore(original);
  return new Set(names.filter((name) => notes.has(name)));
}

/** Whether a line's price, discount or tax isn't as approved. */
async function linesChanged(original: Invoice): Promise<boolean> {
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
export async function returnsMovedExactly(
  ret: Invoice,
  asPosted?: AsPosted
): Promise<boolean> {
  const original = await originalOf(ret);
  return (
    !!(await allTogether(ret, original, asPosted))?.exact &&
    (await wasMoved(ret, original, asPosted))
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
  return before.length > 1
    ? t`${begin} If one of ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, ask your accountant first. Otherwise cancel them, then return all of these goods in one return.`
    : t`${begin} If ${names} is from an earlier month, or its VAT return is filed, or an e-invoice, a refund or a goods return belongs to it, ask your accountant first. Otherwise cancel it, then return all of these goods in one return.`;
}

/** The accountant's entries that a return of all that is left counts, or not. */
export async function entriesLinked(
  ret: Invoice
): Promise<LinkedEntries | null> {
  return (await ret.getReturnCompletion())?.linked ?? null;
}

/** Whether no line at its price has the units that `ret` takes. */
const findsNoLine = (ret: Invoice) =>
  ret.validateReturnQuantities().then(
    () => false,
    (error) => {
      if (error instanceof ValidationError) return true;
      throw error;
    }
  );

export async function assertPaidLinesBack(ret: Invoice): Promise<void> {
  if (!ret.isReturn || !ret.returnAgainst || !(await isPaidOut(ret))) return;
  const right = await paidAsApproved(ret, await originalOf(ret));
  if (right) throw right;
}

/** What the goods `ret` takes cost, discounts and tax included, if known. */
export async function rightTotal(ret: Invoice): Promise<Money | null> {
  const original = await originalOf(ret);
  const units = new Map<number, number>();
  for (const { line, quantity } of (await ret.getReturnTakes(original)).flat())
    units.set(line, (units.get(line) ?? 0) + quantity);
  return units.size ? approvedTotalOf(original, units) : null;
}

/** Whether a return the till paid out only waits for the lines, and why. */
export async function waitsForLines(ret: Invoice): Promise<string | null> {
  if (!ret.isReturn || !ret.returnAgainst || ret.submitted) return null;
  if (!(await isPaidOut(ret))) return null;
  return (await paidAsApproved(ret, await originalOf(ret)))?.message ?? null;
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
export async function chargedFor(
  ret: Invoice,
  asPosted?: AsPosted
): Promise<Money | null> {
  if (!ret.isReturn || !ret.returnAgainst || !ret.items?.length) return null;
  const original = await originalOf(ret);
  const others =
    asPosted && byName(asPosted.filter((d) => d.name !== ret.name));
  let sum = ret.fyo.pesa(0);
  let moved = (await movedLinesTaken(ret, original, others)).length > 0;
  for (const { line, quantity } of (
    await ret.getReturnTakes(original, others)
  ).flat()) {
    const its = original.items![line];
    const units = Math.abs(Number(its.quantity ?? 0));
    if (!units) return null;
    const amount = (its.amount ?? ret.fyo.pesa(0)).abs();
    const rate = (its.rate ?? ret.fyo.pesa(0)).abs();
    if (!comesTo(original, rate, units, amount)) moved = true;
    sum = sum.add(amount.mul(quantityText(quantity / units)));
  }
  return moved ? original.roundToMinorUnit(sum) : null;
}

export interface MadeUpFor {
  /** The returns before that gave back a wrong amount; null: not known. */
  wrong: { name: string; paid: Money; due: Money }[] | null;
  /** Those that went by the changed lines, where it isn't known. */
  notes: string[];
  /** What `ret` gives back, and what its goods cost. */
  paid: Money;
  due: Money | null;
}

/**
 * Where `ret` returns all that is left and comes to exactly what was charged:
 * the returns before whose wrong amount it makes up for. Null for none.
 */
export async function madeUpFor(ret: Invoice): Promise<MadeUpFor | null> {
  const original = await originalOf(ret);
  const before = await original.getSubmittedReturns(ret);
  const notes = await wentByMovedLines(original, before);
  if (!notes.size) return null;
  const docs = [...before, ret];
  const paidBy = (doc: Invoice) => (doc.grandTotal ?? ret.fyo.pesa(0)).abs();
  const dueFor = async (doc: Invoice) => {
    const units = new Map<number, number>();
    const takes = await doc.getReturnTakes(
      original,
      docs.slice(0, docs.indexOf(doc))
    );
    for (const { line, quantity } of takes.flat())
      units.set(line, (units.get(line) ?? 0) + quantity);
    return units.size ? approvedTotalOf(original, units, true) : null;
  };
  /** Only what each line and the total rounded by themselves. */
  const same = (doc: Invoice, due: Money) =>
    paidBy(doc)
      .sub(due)
      .abs()
      .lte(ret.minorUnit.mul((doc.items?.length ?? 0) + 1));
  const due = await dueFor(ret);
  const paid = paidBy(ret);
  const wrong: MadeUpFor['wrong'] = [];
  for (const doc of before.filter(({ name }) => notes.has(name!))) {
    const its = due && (await dueFor(doc));
    if (!its) return { wrong: null, notes: [...notes], paid, due: null };
    if (!same(doc, its))
      wrong.push({ name: doc.name!, paid: paidBy(doc), due: its });
  }
  if (!wrong.length || same(ret, due!)) return null;
  return { wrong, notes: [...notes], paid, due };
}
