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
 * Each supplier's entries are read in date order, and an entry never changes
 * what an earlier one was given. So a filed form stays as it was filed; the
 * one exception is a contractor's advance, above.
 * - What is linked to an invoice pays it: the assets' share is payment × the
 *   assets' unpaid amount ÷ the invoice's, so the last payment takes the rest.
 * - What is linked to nothing is a guess: debts already there, assets first;
 *   what is left is an advance, for the bills that follow. It is one from its
 *   own date, or from the later entry that freed it (below): until then its
 *   cash was on the line of what it was taken to pay.
 * - An entry that shows a guess was wrong (a link, a credit note, money back)
 *   puts it right in its own period, and is named (`correctedHere`). Over the
 *   periods line 21 has each asset's cash once, and up to any day never more
 *   than the supplier had been paid by then.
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
  | 'advanceFreed'
  | 'assetByJournal'
  | 'correctedHere';

export interface AssetPayment {
  /**
   * Where the cash is shown: the payment, the entry that freed it, or the
   * bill an advance was for.
   */
  at: EntryRef;
  account: string;
  payable: string;
  /** Positive paid, negative given back. */
  amount: Money;
  rule: 'assetPaid' | 'advance' | 'refund' | 'corrected';
  /** When the cash moved; null before the books. */
  paidOn: string | null;
  /** The bill it paid; null for money given back and a correction. */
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
  /** The entry that made it an advance: itself, or the one that freed it. */
  since: SupplierEvent;
}
/** Money a later entry showed wasn't for what it was taken to pay. */
type Freed = Pick<Open, 'event' | 'left'>;
/** What a payment linked to nothing was taken to pay. */
interface Guess {
  event: Of<'payment'>;
  bill: Bill;
  amount: Money;
  assets: Map<string, Money>;
}
export interface NamedEntry {
  at: EntryRef;
  reason: AssetPaymentReason;
  /** correctedHere: when what it corrects was paid; none before the books. */
  paidOn?: string;
}

/** `events` are every period's; a supplier's are read by date. */
export function assetPayments(
  events: SupplierEvent[],
  zero: Money,
  decimals: number
): { payments: AssetPayment[]; named: NamedEntry[] } {
  const payments: AssetPayment[] = [];
  let named: NamedEntry[] = [];
  const min = (a: Money, b: Money) => (a.lte(b) ? a : b);
  const round = (v: Money) => roundHalfAwayFromZero(v, decimals);
  const sum = (m: Map<string, Money>) =>
    [...m.values()].reduce((a, v) => a.add(v), zero);
  const ref = ({ referenceType, referenceName, date }: EntryRef): EntryRef => ({
    referenceType,
    referenceName,
    date,
  });
  const sameEntry = (a: EntryRef, b: EntryRef) =>
    a.referenceType === b.referenceType && a.referenceName === b.referenceName;
  const name = (at: EntryRef, reason: AssetPaymentReason, paidOn?: string) => {
    const old = named.find((n) => n.reason === reason && sameEntry(n.at, at));
    if (!old) named.push({ at: ref(at), reason, paidOn });
    else if (old.paidOn && (!paidOn || paidOn < old.paidOn))
      old.paidOn = paidOn;
  };

  /** The opening entry has a day in the books; its money was paid before. */
  const madeOn = (e: Of<'payment'>) => (e.opening ? undefined : e.date);

  const bySupplier = new Map<string, SupplierEvent[]>();
  for (const e of events)
    bySupplier.set(e.party, [...(bySupplier.get(e.party) ?? []), e]);
  for (const [party, own] of bySupplier) supplier(party, own);
  return { payments, named };

  function supplier(party: string, own: SupplierEvent[]) {
    const bills: Bill[] = [];
    const guesses: Guess[] = [];
    /** Paid, with nothing owed: for the bills that follow. */
    const open: Open[] = [];
    /** Given back after it was paid for: assets per account, goods as null. */
    const returned = new Map<string | null, Money>();
    /** Money back before the credit note it is for. */
    const early: { event: Of<'receipt'>; left: Money }[] = [];
    /** Advances that money back was taken to be of. */
    const gone: { back: Of<'receipt'>; event: Of<'payment'>; left: Money }[] =
      [];

    // A day's bills come before its payments, those with assets first.
    const rank = (e: SupplierEvent) =>
      e.kind !== 'bill' ? 2 : e.assets.size ? 0 : 1;
    const ordered = [...own].sort(
      (a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b)
    );
    for (const e of ordered) {
      if (e.kind === 'bill') billed(e);
      else if (e.kind === 'payment') paid(e);
      else if (e.kind === 'note') credited(e);
      else givenBack(e);
    }
    if (party)
      for (const p of open)
        if (p.left.isPositive() && p.event.shown.isPositive())
          if (!p.event.opening)
            name(p.since, p.since === p.event ? 'openAdvance' : 'advanceFreed');

    function billed(event: Of<'bill'>) {
      const bill: Bill = {
        event,
        unpaid: event.total,
        assets: new Map(event.assets),
      };
      bills.push(bill);
      for (const p of open) {
        const v = min(p.left, bill.unpaid);
        if (!v.isPositive()) continue;
        p.left = p.left.sub(v);
        const assets = share(bill, v);
        guesses.push({ event: p.event, bill, amount: v, assets });
        // A contractor's is on 21 from when it was one.
        if (!event.onSite) {
          if (pay(p.event, bill, assets, event)) name(event, 'paidInAdvance');
        } else pay(p.event, bill, assets, p.since);
      }
    }

    function paid(e: Of<'payment'>) {
      let [direct, set] = [e.amount, e.set];
      const freed: Freed[] = [];
      for (const l of e.links) {
        const bill = bills.find((b) => b.event.invoice === l.invoice);
        const cash = min(l.amount, direct);
        const advance = min(l.amount.sub(cash), set);
        set = set.sub(advance);
        if (!bill) continue;
        if (advance.isPositive()) setAgainst(bill, advance, e);
        if (!cash.isPositive()) continue;
        freed.push(...makeRoom(bill, cash, e));
        const v = min(cash, bill.unpaid);
        direct = direct.sub(v);
        pay(e, bill, share(bill, v), e);
      }
      for (const f of freed) guess(f.event, f.left, e);
      guess(e, direct, e);
    }

    function credited(e: Of<'note'>) {
      const bill = bills.find((b) => b.event.invoice === e.of);
      const freed = bill ? makeRoom(bill, e.total, e) : [];
      const unpaid = bill ? min(e.total, bill.unpaid) : zero;
      if (bill) bill.unpaid = bill.unpaid.sub(unpaid);
      let goods = e.total.sub(unpaid);
      for (const [account, v] of e.assets) {
        const had = bill?.assets.get(account) ?? zero;
        // The assets' unpaid part first; what was paid comes back as money.
        const off = min(v, had);
        bill?.assets.set(account, had.sub(off));
        const back = min(v.sub(off), goods);
        goods = goods.sub(back);
        returned.set(account, (returned.get(account) ?? zero).add(back));
      }
      returned.set(null, (returned.get(null) ?? zero).add(goods));
      for (const r of early) r.left = refund(r.event, r.left, e);
      for (const f of freed) guess(f.event, f.left, e);
    }

    function givenBack(e: Of<'receipt'>) {
      let left = refund(e, e.amount, e);
      for (const p of open) {
        const v = min(left, p.left);
        left = left.sub(v);
        p.left = p.left.sub(v);
        if (v.isPositive()) gone.push({ back: e, event: p.event, left: v });
      }
      // An advance returned that a bill was taken to have used.
      for (const bill of [...bills].reverse())
        for (const f of undo((b) => b === bill, left, e)) {
          left = left.sub(f.left);
          gone.push({ back: e, event: f.event, left: f.left });
        }
      if (left.isPositive()) early.push({ event: e, left });
    }

    /** Money back for returned assets, at `at`; gives what is left of it. */
    function refund(e: Of<'receipt'>, amount: Money, at: SupplierEvent) {
      let left = amount;
      for (const [account, v] of returned) {
        const part = min(left, v);
        if (!part.isPositive()) continue;
        returned.set(account, v.sub(part));
        left = left.sub(part);
        if (account === null) continue;
        payments.push({
          at: ref(at),
          account,
          payable: e.payable,
          amount: part.neg(),
          rule: 'refund',
          paidOn: e.date,
          bill: null,
        });
        if (!e.linked) name(at, 'refund');
      }
      return left;
    }

    /** `amount` of a payment linked to nothing, against what is owed. */
    function guess(e: Of<'payment'>, amount: Money, at: SupplierEvent) {
      let left = amount;
      if (!left.isPositive()) return;
      const owed = [...bills];
      const mixed = owed.some((b) => b.unpaid.gt(sum(b.assets)));
      const shown = e.shown.add(e.unclear).isPositive();
      const take = (bill: Bill, v: Money, assets: Map<string, Money>) => {
        left = left.sub(v);
        guesses.push({ event: e, bill, amount: v, assets });
      };
      const assets = (b: Bill) => {
        const v = min(left, sum(b.assets));
        if (!v.isPositive()) return;
        const parts = takeAssets(b, v);
        take(b, v, parts);
        if (!pay(e, b, parts, at) || at !== e) return;
        if (b.event.invoice) name(e, 'unlinkedPayment');
        else if (mixed) name(e, 'assetByJournal');
      };
      const others = (b: Bill) => {
        const v = min(left, b.unpaid.sub(sum(b.assets)));
        if (!v.isPositive()) return;
        b.unpaid = b.unpaid.sub(v);
        take(b, v, new Map());
      };
      // Without cash, other debts go first.
      owed.forEach(shown ? assets : others);
      owed.forEach(shown ? others : assets);
      if (left.isPositive()) open.push({ event: e, left, since: at });
    }

    /** Takes back guesses until `amount` of the bill is unpaid. */
    function makeRoom(bill: Bill, amount: Money, at: SupplierEvent) {
      return undo((b) => b === bill, amount.sub(bill.unpaid), at);
    }

    /** Takes back up to `amount` of the guesses on such bills, newest first. */
    function undo(
      on: (bill: Bill) => boolean,
      amount: Money,
      at: SupplierEvent
    ): Freed[] {
      const freed: Freed[] = [];
      let left = amount;
      for (const g of [...guesses].reverse()) {
        const { bill } = g;
        const v = on(bill) ? min(left, g.amount) : zero;
        if (!v.isPositive()) continue;
        left = left.sub(v);
        const parts = new Map<string, Money>();
        for (const [a, had] of g.assets) {
          const part = v.eq(g.amount) ? had : round(had.mul(v).div(g.amount));
          parts.set(a, part);
          g.assets.set(a, had.sub(part));
          bill.assets.set(a, (bill.assets.get(a) ?? zero).add(part));
        }
        g.amount = g.amount.sub(v);
        bill.unpaid = bill.unpaid.add(v);
        for (const [account, part] of parts) {
          const amount = kept(g.event, part);
          // A contractor paid before the books was on no period's line.
          if (!amount.isPositive()) continue;
          if (g.event.opening && bill.event.onSite) continue;
          payments.push({
            at: ref(at),
            account,
            payable: g.event.payable,
            amount: amount.neg(),
            rule: 'corrected',
            paidOn: g.event.opening ? null : g.event.date,
            bill: null,
          });
          name(at, 'correctedHere', madeOn(g.event));
        }
        freed.push({ event: g.event, left: v });
      }
      return freed;
    }

    /**
     * An advance set against a bill: what was guessed of it, confirmed. If
     * the advance was taken to have paid another bill, or to have been given
     * back, it wasn't: it pays this one, from here.
     */
    function setAgainst(bill: Bill, amount: Money, at: Of<'payment'>) {
      let left = amount;
      for (const g of guesses) {
        const v = g.bill === bill ? min(left, g.amount) : zero;
        if (!v.isPositive()) continue;
        left = left.sub(v);
        for (const [a, had] of g.assets)
          g.assets.set(
            a,
            v.eq(g.amount) ? zero : had.sub(round(had.mul(v).div(g.amount)))
          );
        g.amount = g.amount.sub(v);
      }
      if (!guesses.some((g) => g.bill === bill && g.amount.isPositive()))
        named = named.filter(
          (n) => n.reason !== 'paidInAdvance' || !sameEntry(n.at, bill.event)
        );
      // Nothing is open while a bill is unpaid: it would have paid the bill.
      left = min(left, bill.unpaid);
      const settle = (event: Of<'payment'>, v: Money) => {
        left = left.sub(v);
        pay(event, bill, share(bill, v), at);
      };
      for (const f of undo((b) => b !== bill, left, at))
        settle(f.event, f.left);
      for (const r of [...gone].reverse()) {
        const v = min(left, r.left);
        if (!v.isPositive()) continue;
        r.left = r.left.sub(v);
        settle(r.event, v);
        const rest = refund(r.back, v, at);
        if (rest.isPositive()) early.push({ event: r.back, left: rest });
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

  /** Of `v`, what the payment shows as cash. */
  function kept(e: Of<'payment'>, v: Money) {
    const shown = e.shown.add(e.unclear);
    return shown.gte(e.amount) ? v : round(v.mul(shown).div(e.amount));
  }

  /** Puts what was paid for assets on 21, at `at`; whether it was any. */
  function pay(
    e: Of<'payment'>,
    bill: Bill,
    parts: Map<string, Money>,
    at: SupplierEvent
  ) {
    let any = false;
    // A contractor's is on 21 when it was paid: before the books, never.
    if (e.opening && bill.event.onSite) return any;
    for (const [account, v] of parts) {
      const amount = kept(e, v);
      if (!amount.isPositive()) continue;
      any = true;
      const advance = e.opening || e.date < bill.event.date;
      payments.push({
        at: ref(at),
        account,
        payable: e.payable,
        amount,
        rule: advance ? 'advance' : 'assetPaid',
        paidOn: e.opening ? null : e.date,
        bill: ref(bill.event),
      });
      // Not its own day nor its bill's: an entry showed what it was for.
      if (at !== e && at !== bill.event) name(at, 'correctedHere', madeOn(e));
      if (bill.event.foreign) name(at, 'foreignInvoice');
      if (e.unclear.isPositive()) name(at, 'partlyCash');
    }
    return any;
  }
}
