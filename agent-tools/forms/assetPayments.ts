/**
 * Task vn10 (#108, #110): when the money for a fixed asset bought on credit
 * was paid, for B03's line 21 (cashLines.ts). An asset put on 331 moved no
 * cash; each payment to its supplier is matched to it here.
 *
 * What the circulars say of money advanced (TT133 Điều 81, Mã số 21; the
 * same words in Circular 99's Phụ lục IV). Line 21 takes in:
 *   "Số tiền đã ứng trước cho nhà thầu XDCB nhưng chưa nghiệm thu khối lượng"
 * and reads 331 for
 *   "khoản ứng trước hoặc trả nợ cho nhà thầu XDCB, trả nợ cho người bán
 *   TSCĐ, BĐSĐT";
 * the receivables line takes "số trả trước cho người bán" and leaves out
 * "Số tiền ứng trước cho nhà thầu XDCB". So:
 * - an advance to a building contractor (its bill is on 241) is on 21 in the
 *   period it is paid, once the books say what it was for: the contractor's
 *   bill, in that period or a later one. A bill of a later period changes the
 *   earlier one's form, which then names the advance, the bill and the amount
 *   (`advanceBilledLater`, the lead, 2026-12-16): never in silence;
 * - of an advance to a supplier of finished assets (211, 213, 217) the text
 *   says nothing. It keeps the statement's line: on 21 with the bill, and
 *   the form names the bill.
 *
 * The rule throughout (the lead, 2026-12-16): cash the statement had on 21
 * stays on 21 where the books don't say what it paid for, and the entry is
 * named; it never leaves 21 in silence.
 *
 * Per supplier, in this order:
 * 1. what is linked to an invoice: the assets' share is payment × the
 *    assets' unpaid amount ÷ the invoice's, so the last payment takes the
 *    rest. A 331 debit against the invoice and credit in the same entry sets
 *    the oldest advances against it;
 * 2. what is linked to nothing: debts already there, assets first, then the
 *    bills that follow.
 */
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';

export interface EntryRef {
  referenceType: string;
  referenceName: string;
  date: string;
}

/** What one entry does on a supplier's 331. */
export type SupplierEvent = EntryRef & { party: string } & (
    | {
        kind: 'bill';
        /** A purchase invoice's name; null for another entry. */
        invoice: string | null;
        payable: string;
        total: Money;
        assets: Map<string, Money>;
        foreign: boolean;
        /** Building work (241): an advance for it is on 21 when paid. */
        onSite: boolean;
      }
    | {
        /** A credit note: positive amounts taken off its invoice. */
        kind: 'note';
        payable: string;
        of: string;
        total: Money;
        assets: Map<string, Money>;
      }
    | {
        kind: 'payment';
        payable: string;
        /** Debit − credit on 331. */
        amount: Money;
        /** Of it, in cash, or shown as cash (a loan, an offset). */
        shown: Money;
        /** Of it, against an account that doesn't say: kept, and named. */
        unclear: Money;
        /** 331 on both sides: an advance set against a bill. */
        set: Money;
        links: { invoice: string; amount: Money }[];
        /** The opening entry: paid before the books. */
        opening: boolean;
      }
    | {
        /** Money back from the supplier. */
        kind: 'receipt';
        payable: string;
        amount: Money;
        linked: boolean;
      }
  );

export type AssetPaymentReason =
  | 'foreignInvoice'
  | 'partlyCash'
  | 'refund'
  | 'unlinkedPayment'
  | 'paidInAdvance'
  | 'openAdvance'
  | 'assetByJournal';

export interface AssetPayment {
  /** Where the cash is shown: the payment, or the bill an advance was for. */
  at: EntryRef;
  account: string;
  payable: string;
  /** Positive paid, negative given back. */
  amount: Money;
  rule: 'assetPaid' | 'advance' | 'refund';
  /** When the cash moved; null before the books. */
  paidOn: string | null;
  /** The bill it paid; null for money given back. */
  bill: EntryRef | null;
}

type Of<K extends SupplierEvent['kind']> = Extract<SupplierEvent, { kind: K }>;
interface Bill {
  event: Of<'bill'>;
  unpaid: Money;
  assets: Map<string, Money>;
}
interface Open {
  event: Of<'payment'>;
  left: Money;
}

/** `events` are every period's, oldest first. */
export function assetPayments(
  events: SupplierEvent[],
  zero: Money,
  decimals: number
): {
  payments: AssetPayment[];
  named: { at: EntryRef; reason: AssetPaymentReason }[];
} {
  const payments: AssetPayment[] = [];
  const named: { at: EntryRef; reason: AssetPaymentReason }[] = [];
  const min = (a: Money, b: Money) => (a.lte(b) ? a : b);
  const round = (v: Money) => roundHalfAwayFromZero(v, decimals);
  const sum = (m: Map<string, Money>) =>
    [...m.values()].reduce((a, v) => a.add(v), zero);
  const name = (at: EntryRef, reason: AssetPaymentReason) => {
    const same = named.some(
      (n) =>
        n.reason === reason &&
        n.at.referenceType === at.referenceType &&
        n.at.referenceName === at.referenceName
    );
    if (!same) named.push({ at, reason });
  };
  const ref = ({ referenceType, referenceName, date }: EntryRef): EntryRef => ({
    referenceType,
    referenceName,
    date,
  });

  const bySupplier = new Map<string, SupplierEvent[]>();
  for (const e of events)
    bySupplier.set(e.party, [...(bySupplier.get(e.party) ?? []), e]);
  for (const [party, own] of bySupplier) supplier(party, own);
  return { payments, named };

  function supplier(party: string, own: SupplierEvent[]) {
    const of = <K extends SupplierEvent['kind']>(kind: K) =>
      own.filter((e): e is Of<K> => e.kind === kind);
    const bills: Bill[] = of('bill').map((event) => ({
      event,
      unpaid: event.total,
      assets: new Map(event.assets),
    }));
    const open: Open[] = of('payment').map((event) => ({
      event,
      left: event.amount.sub(
        min(
          event.amount,
          event.links.reduce((a, l) => a.add(l.amount), zero)
        )
      ),
    }));
    /** Assets given back after they were paid for, per account. */
    const returned = new Map<string, Money>();

    // 1. What is linked, and credit notes, in order.
    for (const e of own) {
      if (e.kind === 'note') credit(e);
      if (e.kind !== 'payment') continue;
      let [direct, set] = [e.amount, e.set];
      for (const l of e.links) {
        const bill = bills.find((b) => b.event.invoice === l.invoice);
        const cash = min(l.amount, direct);
        direct = direct.sub(cash);
        const advance = min(l.amount.sub(cash), set);
        set = set.sub(advance);
        if (!bill) continue;
        if (cash.isPositive()) pay(e, bill, share(bill, cash));
        if (advance.isPositive()) fromAdvances(e, bill, advance);
      }
    }

    // 2. What is linked to nothing. Without cash, other debts go first.
    for (const p of open) {
      const { event } = p;
      const before = bills.filter((b) => b.event.date <= event.date);
      const mixed = before.some((b) => b.unpaid.gt(sum(b.assets)));
      const shown = event.shown.add(event.unclear).isPositive();
      const assets = (b: Bill) => {
        const v = min(p.left, sum(b.assets));
        if (!v.isPositive()) return;
        p.left = p.left.sub(v);
        const early = b.event.date > event.date || event.opening;
        pay(event, b, takeAssets(b, v));
        if (!shown) return;
        if (early) {
          if (!b.event.onSite) name(b.event, 'paidInAdvance');
        } else if (b.event.invoice) name(event, 'unlinkedPayment');
        else if (mixed) name(event, 'assetByJournal');
      };
      const others = (b: Bill) => {
        const v = min(p.left, b.unpaid.sub(sum(b.assets)));
        if (!v.isPositive()) return;
        p.left = p.left.sub(v);
        b.unpaid = b.unpaid.sub(v);
      };
      before.forEach(shown ? assets : others);
      before.forEach(shown ? others : assets);
      for (const b of bills.filter((x) => !before.includes(x))) {
        assets(b);
        others(b);
      }
    }

    // 3. Money back: for assets returned, then for what was overpaid.
    for (const e of of('receipt')) {
      let left = e.amount;
      for (const [account, v] of returned) {
        const part = min(left, v);
        if (!part.isPositive()) continue;
        returned.set(account, v.sub(part));
        left = left.sub(part);
        payments.push({
          at: ref(e),
          account,
          payable: e.payable,
          amount: part.neg(),
          rule: 'refund',
          paidOn: e.date,
          bill: null,
        });
        if (!e.linked) name(e, 'refund');
      }
      for (const p of open) {
        const v = min(left, p.left);
        left = left.sub(v);
        p.left = p.left.sub(v);
      }
    }
    if (party)
      for (const p of open)
        if (p.left.isPositive() && p.event.shown.isPositive())
          if (!p.event.opening) name(p.event, 'openAdvance');

    function credit(e: Of<'note'>) {
      const bill = bills.find((b) => b.event.invoice === e.of);
      const unpaid = bill ? min(e.total, bill.unpaid) : zero;
      if (bill) bill.unpaid = bill.unpaid.sub(unpaid);
      for (const [account, v] of e.assets) {
        const had = bill?.assets.get(account) ?? zero;
        // The assets' unpaid part first; what was paid comes back as money.
        const off = min(v, had);
        bill?.assets.set(account, had.sub(off));
        const back = min(v.sub(off), e.total.sub(unpaid));
        returned.set(account, (returned.get(account) ?? zero).add(back));
      }
    }

    function fromAdvances(e: Of<'payment'>, bill: Bill, amount: Money) {
      const parts = share(bill, amount);
      let left = amount;
      for (const p of open) {
        const v = min(left, p.left);
        if (!v.isPositive() || p.event.date > e.date) continue;
        const own = new Map<string, Money>();
        for (const [a, part] of [...parts]) {
          const mine = v.eq(left) ? part : round(part.mul(v).div(left));
          own.set(a, mine);
          parts.set(a, part.sub(mine));
        }
        left = left.sub(v);
        p.left = p.left.sub(v);
        pay(p.event, bill, own);
      }
    }
  }

  /** The assets' share of paying `amount` of a bill, and takes it off. */
  function share(bill: Bill, amount: Money): Map<string, Money> {
    const paid = min(amount, bill.unpaid);
    const parts = new Map<string, Money>();
    if (!paid.isPositive()) return parts;
    for (const [a, v] of bill.assets) {
      const part = paid.eq(bill.unpaid)
        ? v
        : round(v.mul(paid).div(bill.unpaid));
      if (part.isZero()) continue;
      parts.set(a, part);
      bill.assets.set(a, v.sub(part));
    }
    bill.unpaid = bill.unpaid.sub(paid);
    return parts;
  }

  function takeAssets(bill: Bill, amount: Money): Map<string, Money> {
    const parts = new Map<string, Money>();
    let left = amount;
    for (const [a, v] of bill.assets) {
      const part = min(left, v);
      if (!part.isPositive()) continue;
      parts.set(a, part);
      bill.assets.set(a, v.sub(part));
      left = left.sub(part);
    }
    bill.unpaid = bill.unpaid.sub(amount);
    return parts;
  }

  function pay(e: Of<'payment'>, bill: Bill, parts: Map<string, Money>) {
    const kept = e.shown.add(e.unclear);
    for (const [account, v] of parts) {
      const part = kept.gte(e.amount) ? v : round(v.mul(kept).div(e.amount));
      if (!part.isPositive()) continue;
      const early = e.opening || e.date < bill.event.date;
      const at = early && !bill.event.onSite ? bill.event : e;
      // Paid before the books, to a contractor: in no period of theirs.
      if (at.kind === 'payment' && at.opening) continue;
      payments.push({
        at: ref(at),
        account,
        payable: e.payable,
        amount: part,
        rule: early ? 'advance' : 'assetPaid',
        paidOn: e.opening ? null : e.date,
        bill: ref(bill.event),
      });
      if (bill.event.foreign) name(at, 'foreignInvoice');
      if (e.unclear.isPositive()) name(at, 'partlyCash');
    }
  }
}
