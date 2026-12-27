/**
 * Issue 410: one tax account, two kinds of money. Pure.
 *
 * - `main`: the wage tax, the insurance or the union fee.
 * - `other`: on 3335 tax withheld from anything else; on 338x money received
 *   for the staff (a benefit from the insurer), which is owed to them.
 *
 * Which kind a payment was for isn't in the books. It is known when it is
 * linked to the entry that booked it, when only one kind was open, when it
 * pays all that was open, or by its amount, if that fits one kind alone. Else
 * it isn't placed: both kinds stay open in full, and it is counted once in
 * their total (the lead's rule: the higher amount, never "paid" by a guess).
 *
 * Day by day, so that a payment is only for what the books had on its day.
 */
import { Units, ZERO } from '../../decimal';
import { sum } from './common';

export type Kind = 'main' | 'other';

export interface DocRef {
  schemaName: string;
  name: string;
  date: string;
}

export type Event = DocRef & { amount: Units } & (
    | {
        is: 'owed';
        kind: Kind;
        /** The item it is listed under. */
        item: string;
        /** By account, where a queue has several: 3383, 3384, 3385. */
        byAccount?: Map<string, Units>;
        /** The day to pay it by, if there is one. */
        due?: string | null;
      }
    /** A payment, or a debit against another account that isn't cash. */
    | {
        is: 'debit';
        /** Known by a link, or by the entry's other side. */
        kind?: Kind;
        item?: string;
        byAccount?: Map<string, Units>;
      }
    /** Debit 338x, credit 334: a benefit claimed from the insurer. */
    | { is: 'claim' }
    /** From the bank or cash. */
    | { is: 'moneyIn' }
  );

export interface Policy {
  /**
   * `tax` (3335): money that comes in is a refund, or tax somebody paid in.
   * `staff` (338x): it is for the staff.
   */
  moneyIn: 'tax' | 'staff';
  /**
   * Insurance: a benefit can be paid to the staff before the insurer's money
   * comes. So a payment is for the insurance only when it pays whole months.
   */
  paidAhead: boolean;
}

export interface Placed extends DocRef {
  kind: Kind;
  /** Only when it is known which item. */
  item?: string;
  amount: Units;
  /** `sameDay`: all that was open is due on one day, so it needs no asking. */
  by: 'known' | 'only' | 'all' | 'amount' | 'sameDay';
  /**
   * Paid before this item was booked, and counted only as the amount is the
   * same: said.
   */
  early?: string;
}

type Over = DocRef & { amount: Units; small: boolean; linked: boolean };

export interface Split {
  placed: Placed[];
  notPlaced: (DocRef & { amount: Units })[];
  /** Open of each kind, before what isn't placed; `other` never below zero. */
  main: Units;
  other: Units;
  /** Of what isn't placed: so much stands in both kinds, and counts once. */
  twice: Units;
  /**
   * Paid beyond everything that was open, and used by nothing since. It isn't
   * taken off what is booked later: the books don't say whether it was too
   * much, or for an amount that was never booked. `small`: the insurer's
   * rounding, less than one in a hundred of what the payment paid.
   */
  over: Over[];
  /** Small rests of months that were paid but for the rounding. */
  rounded: Units;
  /** Claimed from the insurer and not received; `item`: open on that day. */
  claims: (DocRef & { amount: Units; item: string | null })[];
  /** Paid to the staff beyond what was received or claimed. */
  ahead: Units;
  /** What a refund took off a payment, by the payment. */
  refunded: Map<string, Units>;
  /**
   * 3335: came in as money, and nothing had been paid too much. It is open
   * under `other`, as the item PAID_IN.
   */
  paidIn: (DocRef & { amount: Units })[];
}

export const PAID_IN = 'paid-in';

/** Which of these payments to take together: none, one, two, ... all. */
function groupsOf(count: number): number[][] {
  const all = Array.from({ length: count }, (_, i) => i);
  if (count > 8) return [[], ...all.map((i) => [i]), all];
  return Array.from({ length: 1 << count }, (_, bits) =>
    all.filter((i) => bits & (1 << i))
  ).sort((x, y) => x.length - y.length);
}

/** 31 days before. */
const monthBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 31 * 86_400_000)
    .toISOString()
    .slice(0, 10);

const least = (...x: Units[]) => x.reduce((a, b) => (b < a ? b : a));
const above = (x: Units) => (x > ZERO ? x : ZERO);
export const docKey = (d: DocRef) => `${d.schemaName}\u0000${d.name}`;

interface Item {
  item: string;
  open: Units;
  /** All that was booked for it. */
  full: Units;
  byAccount: Map<string, Units>;
  due?: string | null;
}

/** What is open of one kind, by item, in the order it was booked. */
class Open {
  items: Item[] = [];
  get all() {
    return sum(this.items.map((i) => i.open));
  }
  add(
    item: string,
    amount: Units,
    byAccount?: Map<string, Units>,
    due?: string | null
  ) {
    let it = this.items.find((i) => i.item === item);
    if (!it) {
      it = { item, open: ZERO, full: ZERO, byAccount: new Map(), due };
      this.items.push(it);
    }
    it.open += amount;
    it.full += amount;
    for (const [a, x] of byAccount ?? [])
      it.byAccount.set(a, (it.byAccount.get(a) ?? ZERO) + x);
  }
  /** Takes it off `first`, then the oldest; what is left over. */
  take(
    amount: Units,
    first: string[] = [],
    byAccount?: Map<string, Units>
  ): Units {
    let left = amount;
    const isFirst = (i: Item) => first.includes(i.item);
    for (const i of [
      ...this.items.filter(isFirst),
      ...this.items.filter((x) => !isFirst(x)),
    ]) {
      const x = least(left, i.open);
      i.open -= x;
      left -= x;
    }
    for (const [a, x] of byAccount ?? []) {
      let rest = x;
      for (const i of this.items) {
        const has = i.byAccount.get(a) ?? ZERO;
        const y = least(rest, above(has));
        i.byAccount.set(a, has - y);
        rest -= y;
      }
    }
    this.items = this.items.filter((i) => i.open > ZERO);
    return left;
  }
  /** The oldest items, all of them or one, that come to this amount. */
  fits(amount: Units): string[] | null {
    const one = this.items.find((i) => i.open === amount);
    if (one) return [one.item];
    let run = ZERO;
    for (const [k, i] of this.items.entries()) {
      run += i.open;
      if (run === amount) return this.items.slice(0, k + 1).map((x) => x.item);
    }
    return null;
  }
  /**
   * The month, or months in a row, that a payment of this amount pays in
   * full. `nearly`: also less than one in a hundred off it, as an insurer's notice
   * rounds otherwise than the payroll.
   */
  months(amount: Units, nearly = true): string[] | null {
    const is = (x: Units) =>
      x === amount ||
      (nearly && (x > amount ? x - amount : amount - x) * 100n < x);
    const exact = this.fits(amount);
    if (exact) return exact;
    for (const i of this.items) if (is(i.open)) return [i.item];
    for (const from of this.items.keys()) {
      let open = ZERO;
      for (let to = from; to < this.items.length; to += 1) {
        open += this.items[to].open;
        if (is(open)) return this.items.slice(from, to + 1).map((i) => i.item);
        if (open > amount * 2n) break;
      }
    }
    return null;
  }
  /** Whole items on each account it was paid on: 3383 today, 3384 tomorrow. */
  fitsAccounts(paid: Map<string, Units>): boolean {
    const rows = [...paid].filter(([, x]) => x > ZERO);
    return (
      rows.length > 0 &&
      rows.every(([a, x]) => {
        let run = ZERO;
        return this.items.some((i) => {
          const has = i.byAccount.get(a) ?? ZERO;
          run += has;
          return has === x || run === x;
        });
      })
    );
  }
}

export function splitKinds(events: Event[], policy: Policy): Split {
  // A refund undoes a payment that was too much. The payment came before it,
  // and what was too much may have paid for something since: so again from the
  // start, with the payment as it was meant.
  const refunded = new Map<string, Units>();
  const undone = new Set<string>();
  for (;;) {
    const got = run(events, policy, refunded, undone);
    if (!('refund' in got)) return { ...got, refunded };
    let left = got.refund.amount;
    for (const o of got.excess) {
      const x = least(left, o.amount);
      if (x <= ZERO) continue;
      const key = docKey(o);
      refunded.set(key, (refunded.get(key) ?? ZERO) + x);
      left -= x;
    }
    const key = docKey(got.refund);
    undone.add(key);
    refunded.set(key, got.refund.amount - left);
  }
}

type Refund = {
  refund: DocRef & { amount: Units };
  excess: (DocRef & { amount: Units })[];
};

function run(
  events: Event[],
  policy: Policy,
  refunded: Map<string, Units>,
  undone: Set<string>
): Omit<Split, 'refunded'> | Refund {
  const main = new Open();
  const other = new Open();
  const placed: Placed[] = [];
  const claims: Split['claims'] = [];
  const paidIn: Split['paidIn'] = [];
  let pool: Split['notPlaced'] = [];
  /** Beyond all that was open. A payment that makes a whole of it uses it. */
  let over: Over[] = [];
  /** The same, also once it is used: for a refund. */
  const excess: Over[] = [];
  let ahead = ZERO;

  const waits = () => sum(pool.map((p) => p.amount));
  const ref = ({ schemaName, name, date }: DocRef) => ({
    schemaName,
    name,
    date,
  });
  const place = (
    p: DocRef,
    kind: Kind,
    amount: Units,
    by: Placed['by'],
    item?: string,
    byAccount?: Map<string, Units>,
    first: string[] = item ? [item] : []
  ) => {
    if (amount <= ZERO) return;
    const left = (kind === 'main' ? main : other).take(
      amount,
      first,
      byAccount
    );
    const row = { ...ref(p), kind, amount: amount - left, by };
    if (row.amount > ZERO) placed.push(item ? { ...row, item } : row);
    // To the staff, more than came in for them so far.
    if (left > ZERO && kind === 'other' && policy.moneyIn === 'staff') {
      placed.push({ ...ref(p), kind, amount: left, by });
      ahead += left;
    } else if (left > ZERO)
      tooMuch(
        { ...p, amount: left },
        policy.paidAhead && left * 100n < amount - left,
        // Linked to what is booked later. What a payment has left once its
        // entry is paid is too much, like any other.
        by === 'known' && row.amount === ZERO
      );
  };
  /** From the pool, its oldest first. */
  const placePool = (kind: Kind, amount: Units, by: Placed['by']) => {
    let left = amount;
    for (const p of pool) {
      const x = least(left, p.amount);
      p.amount -= x;
      left -= x;
      place(p, kind, x, by);
    }
    pool = pool.filter((p) => p.amount > ZERO);
  };
  /** Of the pool, what can't have been for the other kind. */
  const settle = () => {
    const u = waits();
    const a = main.all;
    const b = other.all;
    if (policy.paidAhead) {
      // No insurance is open, but money for staff is: that is what was paid.
      // One that is more can be insurance paid before its entry: it waits.
      if (a === ZERO)
        for (const p of [...pool])
          if (p.amount <= other.all) {
            pool = pool.filter((x) => x !== p);
            place(p, 'other', p.amount, 'only');
          }
      return;
    }
    if (u === ZERO) return;
    const forMain = above(u - b);
    const forOther = above(u - a);
    placePool('main', least(forMain, a), 'all');
    placePool('other', forOther, 'all');
  };
  const overAll = () => sum(over.map((o) => o.amount));
  const uses = (x: Units) => x > ZERO && x === overAll();
  const takeOver = (these = over) => {
    over = over.filter((p) => !these.includes(p));
    return these;
  };
  /** All that was too much, or all but the rounding, if that is the amount. */
  const overThat = (is: (x: Units) => unknown) =>
    [over, over.filter((p) => !p.small)].find(
      (these) => these.length && is(sum(these.map((p) => p.amount)))
    );
  const tooMuch = (
    p: DocRef & { amount: Units },
    small = false,
    linked = false
  ) => {
    const row = { ...ref(p), amount: p.amount, small, linked };
    over.push(row);
    excess.push({ ...row });
  };
  const debit = (e: Extract<Event, { is: 'debit' }>) => {
    const amount = e.amount - (refunded.get(docKey(e)) ?? ZERO);
    if (amount <= ZERO) return;
    if (e.kind) {
      place(e, e.kind, amount, 'known', e.item, e.byAccount);
      return settle();
    }
    if (policy.paidAhead) {
      insurance(e, amount);
      return settle();
    }
    const a = main.all;
    const b = other.all;
    const together = amount + waits();
    // What was too much before is used only by a payment that is no whole
    // amount without it.
    const alone = main.fits(amount) ?? other.fits(amount);
    if (together >= a + b || (!alone && b === ZERO && uses(a + b - together))) {
      // All that is open is paid, whatever each payment was for.
      pool.push({ ...ref(e), amount });
      if (together < a + b) pool.unshift(...takeOver());
      placePool('main', a, b > ZERO ? 'all' : 'only');
      placePool('other', b, a > ZERO ? 'all' : 'only');
      for (const p of pool) tooMuch(p);
      pool = [];
      return;
    }
    if (a === ZERO || b === ZERO) {
      const kind = a === ZERO ? 'other' : 'main';
      const whole =
        !alone && (kind === 'main' ? main : other).fits(amount + overAll());
      place(e, kind, amount, 'only');
      if (whole) for (const p of takeOver()) place(p, kind, p.amount, 'only');
      return;
    }
    // While another payment waits, what is really open of a kind can be less
    // than it shows: so no amount tells anything. Together they will.
    const forMain = pool.length ? null : main.fits(amount);
    const forOther = pool.length ? null : other.fits(amount);
    if (forOther && !forMain)
      return place(
        e,
        'other',
        amount,
        'amount',
        forOther.length === 1 ? forOther[0] : undefined
      );
    if (forMain && !forOther) return place(e, 'main', amount, 'amount');
    // All due on one day: the owner owes the rest of the sum, whatever this
    // was for.
    const days = new Set([...main.items, ...other.items].map((i) => i.due));
    if (!pool.length && days.size === 1 && [...days][0]) {
      const x = least(amount, a);
      place(e, 'main', x, 'sameDay');
      return place(e, 'other', amount - x, 'sameDay');
    }
    pool.push({ ...ref(e), amount });
    settle();
  };

  /**
   * Whole months are the insurance, and so is what is more than all that is
   * open. All else is asked about, also what was paid while nothing was open:
   * it can be a benefit for the staff.
   */
  const insurance = (
    e: Extract<Event, { is: 'debit' }>,
    amount: Units
  ): void => {
    const a = main.all;
    const b = other.all;
    if (other.fits(amount) && !main.months(amount, false))
      return place(e, 'other', amount, 'amount', 'received');
    if (a > ZERO && b > ZERO && amount === a + b) {
      place(e, 'main', a, 'all');
      return place(e, 'other', b, 'all');
    }
    pool.push({ ...ref(e), amount });
    if (other.fits(amount)) return;
    if (wholeMonths(null, e.byAccount)) return;
    // What fits in the staff's money can be for them: then it is asked about.
    if (a > ZERO && amount > a && amount > b) {
      pool.pop();
      place(e, 'main', a, b > ZERO || waits() > ZERO ? 'amount' : 'only');
      if (b > ZERO) pool.push({ ...ref(e), amount: amount - a });
      else tooMuch({ ...e, amount: amount - a });
    }
  };
  /** Places what waits where it pays whole months: the last with some more. */
  const wholeMonths = (
    /** Only one payment alone, made from this day on; else with the last. */
    from: string | null,
    byAccount?: Map<string, Units>
  ): boolean => {
    if (main.all === ZERO) return false;
    const last = pool.length - 1;
    const by: Placed['by'] =
      other.all > ZERO || pool.length > 1 ? 'amount' : 'only';
    for (const its of groupsOf(pool.length)) {
      if (
        from !== null
          ? its.length !== 1 || pool[its[0]].date < from
          : !its.includes(last)
      )
        continue;
      const these = its.map((i) => pool[i]);
      const all = sum(these.map((p) => p.amount));
      const whole = main.months(all, its.length === 1);
      const more = whole
        ? undefined
        : overThat((x) => main.months(all + x, false));
      if (!whole && !more) continue;
      const months =
        whole ||
        main.months(all + sum((more ?? []).map((p) => p.amount)), false) ||
        [];
      pool = pool.filter((p) => !these.includes(p));
      if (more) these.unshift(...takeOver(more));
      for (const p of these)
        place(p, 'main', p.amount, by, undefined, undefined, months);
      return true;
    }
    if (byAccount && main.fitsAccounts(byAccount)) {
      const p = pool.pop()!;
      place(p, 'main', p.amount, by, undefined, byAccount);
      return true;
    }
    return false;
  };

  for (const e of events) {
    if (e.is === 'owed') {
      (e.kind === 'main' ? main : other).add(
        e.item,
        e.amount,
        e.byAccount,
        e.due
      );
      // Paid some days before its entry: one payment of the same amount. Not
      // several that come to it by chance, nor one of long ago.
      const from = monthBefore(e.date);
      const placedBefore = placed.length;
      if (policy.paidAhead && e.kind === 'main') wholeMonths(from);
      const its = e.kind === 'main' ? main : other;
      const open = its.items.find((i) => i.item === e.item)?.open ?? ZERO;
      const same = [e.amount, open, its.all];
      const early = over.find(
        (p) => same.includes(p.amount) && (p.linked || p.date >= from)
      );
      for (const p of takeOver(early ? [early] : []))
        place(p, e.kind, p.amount, 'only', e.item);
      // Insurance and the union fee are often paid in their own month (the
      // payroll's, or its entry's) before that is entered: no word. Tax isn't.
      for (const r of placed.slice(placedBefore))
        if (
          !(early?.linked && docKey(early) === docKey(r)) &&
          !(
            policy.moneyIn === 'staff' &&
            [e.date.slice(0, 7), e.item].includes(r.date.slice(0, 7))
          )
        )
          r.early = e.item;
    } else if (e.is === 'debit') debit(e);
    else if (e.is === 'claim')
      claims.push({
        ...ref(e),
        amount: e.amount,
        item: main.items[0]?.item ?? null,
      });
    else {
      const key = docKey(e);
      let amount = e.amount - (refunded.get(key) ?? ZERO);
      if (amount <= ZERO) continue;
      // The insurer's money is mostly a benefit: a refund only when it is just
      // what was too much.
      const back =
        policy.moneyIn === 'tax' ? excess : overThat((x) => x === amount) ?? [];
      if (!undone.has(key) && back.length)
        return { refund: { ...ref(e), amount }, excess: back };
      if (policy.moneyIn === 'tax') {
        paidIn.push({ ...ref(e), amount });
        other.add(PAID_IN, amount);
        continue;
      }
      // From the insurer: what was claimed, or was paid to the staff before.
      for (const c of claims) {
        const x = least(amount, c.amount);
        c.amount -= x;
        amount -= x;
      }
      const same = groupsOf(pool.length).find(
        (its) => its.length && sum(its.map((i) => pool[i].amount)) === amount
      );
      if (same) {
        for (const i of same)
          placed.push({ ...pool[i], kind: 'other', by: 'amount' });
        pool = pool.filter((_, i) => !same.includes(i));
        amount = ZERO;
      }
      const x = least(amount, ahead);
      ahead -= x;
      if (amount > x) other.add('received', amount - x);
    }
  }
  return {
    placed,
    notPlaced: pool,
    main: main.all,
    other: other.all,
    twice: least(waits(), main.all, other.all),
    over,
    rounded: policy.paidAhead
      ? sum(main.items.filter((i) => i.open * 100n < i.full).map((i) => i.open))
      : ZERO,
    claims: claims.filter((c) => c.amount > ZERO),
    ahead,
    paidIn,
  };
}
