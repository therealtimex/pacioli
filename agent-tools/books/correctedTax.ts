/**
 * Issue 279 (task wo1): VAT held until payment moves between two of the
 * company's own accounts (held, due) in the entry that settles the invoice
 * or refunds it. Until then the VAT books (S1, S2a, S3b) read that move as
 * tax paid, or as input tax refunded, when money moved the other way in the
 * same entry: a refund to a customer, or a payment's write-off as posted
 * before issue 263. `vatMoved` finds the move, so the books leave it out.
 *
 * The ledger entries were right; what the book showed wasn't. A copy may
 * have been printed and signed, so the book says what it showed before, for
 * entries posted before this file was updated only (nothing else could have
 * been printed wrong). `vatMovesNotPaid279` in PatchRun is that moment.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { Label } from 'regional/forms/types';
import type { LedgerEntry } from 'reports/types';
import { heldTaxPairs } from '../finance/tax/common';
import { moneyToString } from '../money';

/** The patch whose run is the moment this file was updated. */
export const VAT_MOVES_NOT_PAID = 'vatMovesNotPaid279';

/**
 * What a book showed too high before the file was updated: the period's tax
 * and the tax paid (`paid`), the tax payable where the form has no paid row
 * (`payable`, S1), or the input tax and the tax refunded (`refunded`).
 */
export interface CorrectedTax {
  kind: 'paid' | 'payable' | 'refunded';
  amount: string;
  /** The day the file was updated, in the company's zone. */
  updatedOn: string;
  words: Label;
}

const netOf = (e: LedgerEntry, zero: Money) =>
  zero.add(e.debit ?? 0).sub(e.credit ?? 0);

/**
 * The accounts VAT of one side moves between: the book's own (`inBook`), and
 * any other a tax names as the held or due account of one of them (VAT may
 * be held outside 33311 or 133).
 */
export async function vatSide(
  fyo: Fyo,
  inBook: (account: string) => boolean,
  notThese: (account: string) => boolean
): Promise<(account: string) => boolean> {
  const others = new Set<string>();
  for (const { holding, releasedTo } of await heldTaxPairs(fyo)) {
    if (inBook(holding)) others.add(releasedTo);
    if (inBook(releasedTo)) others.add(holding);
  }
  return (a) => inBook(a) || (others.has(a) && !notThese(a));
}

/**
 * How much of an entry's VAT debits on the book's accounts (output; its
 * credits for input) only moved to or from another account of the same side.
 * By each account's net, so one account on both sides isn't a move. A
 * journal entry that also records a sale (or a purchase, for input) has VAT
 * of its own on the other side: nothing in it is taken as a move.
 */
export function vatMoved(
  rows: LedgerEntry[],
  o: {
    side: 'output' | 'input';
    inBook: (account: string) => boolean;
    onSide: (account: string) => boolean;
    /** A sale's revenue (output); what a purchase buys (input). */
    ownDocument: (account: string) => boolean;
    zero: Money;
  }
): Money {
  const { zero } = o;
  if (
    rows.some(
      (r) => r.referenceType === 'JournalEntry' && o.ownDocument(r.account)
    )
  )
    return zero;
  const nets = new Map<string, Money>();
  for (const r of rows) {
    if (!o.onSide(r.account)) continue;
    const net = netOf(r, zero);
    nets.set(
      r.account,
      (nets.get(r.account) ?? zero).add(o.side === 'output' ? net : net.neg())
    );
  }
  let left = zero;
  let taken = zero;
  for (const [account, net] of nets) {
    if (net.isNegative()) taken = taken.sub(net);
    else if (o.inBook(account)) left = left.add(net);
  }
  return left.lt(taken) ? left : taken;
}

/** One entry's tax the book showed too high before. */
export interface ShownBefore {
  kind: CorrectedTax['kind'];
  entry: LedgerEntry;
  amount: Money;
}

/** The lines under a book: what was posted before the file was updated. */
export async function correctedTax(
  fyo: Fyo,
  found: ShownBefore[]
): Promise<{ correctedTax?: CorrectedTax[] }> {
  if (!found.length) return {};
  const [run] = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
    fields: ['created'],
    filters: { name: VAT_MOVES_NOT_PAID },
  })) as { created?: string }[];
  // Never run: no moment to compare with, so nothing is claimed.
  const updated = run?.created ? new Date(run.created) : null;
  if (!updated || Number.isNaN(updated.getTime())) return {};

  // When each row was posted. Its name is text there ("000000009") and a
  // number in the rows a book reads.
  const posted = new Map<number, number>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'created'],
    filters: {
      referenceName: [
        'in',
        [...new Set(found.map((f) => f.entry.referenceName))],
      ],
    },
  })) as { name: string | number; created: string }[])
    posted.set(Number(r.name), new Date(r.created).getTime());

  const totals = new Map<CorrectedTax['kind'], Money>();
  for (const { kind, entry, amount } of found) {
    const at = posted.get(Number(entry.name));
    if (at === undefined || !(at < updated.getTime())) continue;
    totals.set(kind, (totals.get(kind) ?? fyo.pesa(0)).add(amount));
  }
  const lines = [...totals].filter(([, v]) => v.isPositive());
  if (!lines.length) return {};
  const { timeZone } = await companyTimeZone(fyo);
  const updatedOn = dateIn(updated, timeZone);
  return {
    correctedTax: lines.map(([kind, v]) => {
      const amount = moneyToString(v);
      return {
        kind,
        amount,
        updatedOn,
        words: correctedTaxWords(kind, amount, updatedOn),
      };
    }),
  };
}

/** What to do with a copy made before (Law on Accounting, Art. 27). */
const KEEP: Label = {
  local:
    'Hãy giữ lại bản đã ký. Nếu báo cáo tài chính của năm đó đã nộp, hãy nhờ kế toán sửa chữa và thuyết minh trên sổ kế toán của năm phát hiện sai sót.',
  en: "Keep any copy you signed. If that year's statements were already filed, ask your accountant to correct and explain it in the books of the year you found it.",
};

/** The line (finance-architect's words, task wo1). */
export const correctedTaxWords = (
  kind: CorrectedTax['kind'],
  amount: string,
  updatedOn: string
): Label => {
  const said: Label = {
    paid: {
      local: `Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày ${updatedOn}, sổ này thể hiện số thuế GTGT phát sinh và số thuế GTGT đã nộp trong kỳ cao hơn ${amount}. Số cuối kỳ không đổi.`,
      en: `Corrected: before Pacioli was updated for this company on ${updatedOn}, this book showed the period's VAT and the VAT paid ${amount} higher. The closing amount is the same.`,
    },
    payable: {
      local: `Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày ${updatedOn}, sổ này thể hiện số thuế GTGT phải nộp cao hơn ${amount}.`,
      en: `Corrected: before Pacioli was updated for this company on ${updatedOn}, this book showed the VAT payable ${amount} higher.`,
    },
    refunded: {
      local: `Đã sửa: trước khi Pacioli được cập nhật cho đơn vị này ngày ${updatedOn}, sổ này thể hiện số thuế GTGT đầu vào và số thuế GTGT đã được hoàn trong kỳ cao hơn ${amount}. Số cuối kỳ không đổi.`,
      en: `Corrected: before Pacioli was updated for this company on ${updatedOn}, this book showed the input VAT and the VAT refunded ${amount} higher. The closing amount is the same.`,
    },
  }[kind];
  return {
    local: `${said.local} ${KEEP.local}`,
    en: `${said.en} ${KEEP.en}`,
  };
};
