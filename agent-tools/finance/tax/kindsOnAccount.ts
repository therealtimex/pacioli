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
 * their total. So the higher amount shows only where something in the books
 * points to the other kind; the bare possibility isn't enough. Where nothing
 * does, a payment is for the oldest amounts, and what it paid too much comes
 * off the next one.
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
        /** Insurance: whom the entry itself points to. */
        points?: Points;
        /** Wages are in the entry too. */
        wages?: boolean;
        /** Whom its lines name, but for suppliers: insurer or staff. */
        names?: string[];
      }
    /** Debit 338x, credit 334: a benefit claimed from the insurer. */
    | { is: 'claim' }
    /** From the bank or cash. */
    | { is: 'moneyIn' }
  );

/**
 * Whom an insurance payment points to. `insurer`: it is on health or
 * unemployment insurance too, or has interest. `alone`: on the social
 * insurance alone, where benefits are as well.
 */
export type Points = 'insurer' | 'alone';

export interface Policy {
  /**
   * `tax` (3335): money that comes in is a refund, or tax somebody paid in.
   * `staff` (338x): it is for the staff.
   */
  moneyIn: 'tax' | 'staff';
  /**
   * Insurance: a benefit can be paid to the staff before the insurer's money
   * comes. What doesn't pay whole months can be one, but in all no more than
   * came in for the staff and wasn't paid out: the rest is insurance.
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
  /** Paid too much before this item was booked, and taken off it: said. */
  carried?: string;
  /** Counted as insurance though the amount doesn't tell: said. */
  unsure?: true;
}

type Over = DocRef & {
  amount: Units;
  linked: boolean;
  /**
   * Comes off what is booked next: of this kind, or for this item.
   */
  carry?: {
    kind?: Kind;
    item?: string;
    /** All of the payment. */
    paid: Units;
    /** What was too much of it at first. */
    whole: Units;
  };
};

export interface Split {
  placed: Placed[];
  notPlaced: (DocRef & { amount: Units })[];
  /** Open of each kind, before what isn't placed; `other` never below zero. */
  main: Units;
  other: Units;
  /** Of what isn't placed: so much stands in both kinds, and counts once. */
  twice: Units;
  /**
   * Paid beyond everything that was open, and used by nothing since. With
   * `carry` it comes off what is booked next. Without, something points to
   * another kind of money, and it stays beside it.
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

/** What was too much comes off what is booked next, whatever that is. */
export const takenOff = (x: Over) => !!x.carry;

export const PAID_IN = 'paid-in';
/** What was owed when the books began: it can be of several months. */
export const OPENING = 'opening';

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

/** How far from an amount a payment can be and still be for it, in a hundred. */
const NEAR = 3n;
/** Of a month's insurance, what can have been withheld from the staff. */
const OF_STAFF = 35n;
const isNear = (x: Units, y: Units) =>
  y > ZERO && (x > y ? x - y : y - x) * 100n <= y * NEAR;

const least = (...x: Units[]) => x.reduce((a, b) => (b < a ? b : a));
const above = (x: Units) => (x > ZERO ? x : ZERO);
/** The accounts that it was paid on. */
const accountsOf = (p: { byAccount?: Map<string, Units> }) =>
  [...(p.byAccount ?? [])].flatMap(([a, x]) => (x > ZERO ? [a] : []));
const accountOf = (p: { byAccount?: Map<string, Units> }) => accountsOf(p)[0];
/** Paid on this account and on others in one entry; or only on others. */
const isOnMore = (e: Event, on: string) =>
  'byAccount' in e && accountsOf(e).includes(on) && accountsOf(e).length > 1;
const isApart = (e: Event, on: string) =>
  'byAccount' in e && accountsOf(e).length > 0 && !accountsOf(e).includes(on);
export const docKey = (d: DocRef) => `${d.schemaName}\u0000${d.name}`;

interface Item {
  item: string;
  open: Units;
  /** All that was booked for it. */
  full: Units;
  /**
   * What came off it as paid too much before, until another payment has paid
   * the rest: the payer may not know.
   */
  rows: Placed[];
  byAccount: Map<string, Units>;
  /** Booked on each account, paid or not. */
  booked: Map<string, Units>;
  due?: string | null;
}

/** What is open of one kind, by item, in the order it was booked. */
class Open {
  items: Item[] = [];
  /** The last month that was booked. */
  last?: Item;
  /** Nothing is open of these now; a month can be booked in several entries. */
  private done = new Map<string, Item>();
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
      it = this.done.get(item) ?? {
        item,
        open: ZERO,
        full: ZERO,
        rows: [],
        byAccount: new Map(),
        booked: new Map(),
        due,
      };
      this.items.push(it);
    }
    it.open += amount;
    it.full += amount;
    if (item !== OPENING) this.last = it;
    for (const [a, x] of byAccount ?? [])
      for (const of of [it.byAccount, it.booked])
        of.set(a, (of.get(a) ?? ZERO) + x);
  }
  /** What a month comes to: the oldest open one, else the last one. */
  get month(): Item | undefined {
    const open = this.items.find((i) => i.item !== OPENING);
    return open ?? this.last ?? this.items[0];
  }
  /** Takes it off `first`, then the oldest; what is left over. */
  take(
    amount: Units,
    first: string[] = [],
    byAccount?: Map<string, Units>,
    /** Paid too much before, so not what the payer reckoned with. */
    credit?: Placed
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
      if (credit && x > ZERO) {
        i.rows.push(credit);
      } else if (x > ZERO && i.open === ZERO) {
        // Paid now, whatever was taken off it before.
        for (const row of i.rows) delete row.carried;
        i.rows = [];
      }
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
    for (const i of this.items) if (i.open === ZERO) this.done.set(i.item, i);
    this.items = this.items.filter((i) => i.open > ZERO);
    return left;
  }
  /** The oldest items, all of them or one, that come to this amount. */
  fits(amount: Units): string[] | null {
    return this.which((x) => x === amount, amount);
  }
  /**
   * Of what is open, or of what was booked: a payer needn't know that they
   * had paid too much before.
   */
  private which(
    is: (x: Units) => boolean,
    amount: Units,
    /** Months in a row from any month on, not only from the oldest. */
    anywhere = false
  ): string[] | null {
    const booked = (i: Item) => i.open + sum(i.rows.map((r) => r.amount));
    for (const size of [(i: Item) => i.open, booked]) {
      const one = this.items.find((i) => is(size(i)));
      if (one) return [one.item];
      for (const from of anywhere ? this.items.keys() : [0]) {
        let run = ZERO;
        for (let to = from; to < this.items.length; to += 1) {
          run += size(this.items[to]);
          if (is(run)) return this.items.slice(from, to + 1).map((i) => i.item);
          if (run > amount * 2n) break;
        }
      }
    }
    return null;
  }
  /** The month, or months in a row, that a payment of just this pays. */
  months(amount: Units): string[] | null {
    return this.fits(amount) ?? this.which((x) => x === amount, amount, true);
  }
  /** One item, or the oldest ones together, up to 3 in 100 off. */
  near(amount: Units): string[] | null {
    return this.fits(amount) ?? this.which((x) => isNear(amount, x), amount);
  }
  /** The same by what is open on one account alone. */
  nearOn(account: string, amount: Units): string[] | null {
    let run = ZERO;
    for (const [k, i] of this.items.entries()) {
      const has = i.byAccount.get(account) ?? ZERO;
      run += has;
      if (isNear(amount, has)) return [i.item];
      if (isNear(amount, run))
        return this.items.slice(0, k + 1).map((x) => x.item);
    }
    return null;
  }
  /** What was booked for these items on these accounts. */
  bookedFor(items: string[], accounts: string[]): Units {
    return sum(
      this.items
        .filter((i) => items.includes(i.item))
        .flatMap((i) => accounts.map((a) => i.booked.get(a) ?? ZERO))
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

/** A payment that isn't placed yet. */
type Waiting = DocRef & {
  amount: Units;
  points?: Points;
  wages?: boolean;
  names?: string[];
  byAccount?: Map<string, Units>;
  /** About as much as a rest that was open. */
  rest?: true;
  /** More than all staff's part of a month, on its day. */
  big?: true;
};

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
  let pool: Waiting[] = [];
  /** Beyond all that was open. A payment that makes a whole of it uses it. */
  let over: Over[] = [];
  /** The same, also once it is used: for a refund. */
  const excess: Over[] = [];
  let ahead = ZERO;
  /** All that a payment came to on this account. */
  const paidBy = new Map<string, Units>();
  /** The accounts that each payment was made on. */
  const paidOn = new Map(
    events.flatMap((e) =>
      e.is === 'debit' ? [[docKey(e), accountsOf(e)] as const] : []
    )
  );
  /** What was paid that day on the same account, and not refunded. */
  const ofDay = (p: DocRef) =>
    sum(
      events.map((e) =>
        e.is === 'debit' &&
        e.date === p.date &&
        accountOf(e) === paidOn.get(docKey(p))?.[0]
          ? paidBy.get(docKey(e)) ?? ZERO
          : ZERO
      )
    );
  for (const e of events)
    if (e.is === 'debit')
      paidBy.set(docKey(e), e.amount - (refunded.get(docKey(e)) ?? ZERO));

  /** With what was paid that day on the same account, of about the same size. */
  const halvesOf = (p: Waiting) =>
    sum(
      events.map((e) => {
        if (e.is !== 'debit' || e.date !== p.date) return ZERO;
        const x = paidBy.get(docKey(e)) ?? ZERO;
        return accountOf(e) === accountOf(p) && isNear(x, p.amount) ? x : ZERO;
      })
    );
  /** The days with a payment on an account that only the insurer's are on. */
  const besideInsurers = new Set(
    events.flatMap((e) =>
      e.is === 'debit' && e.points === 'insurer' ? [e.date] : []
    )
  );

  /** Paid more than a benefit is: never asked about, but it is said. */
  const paidMore = new Set<string>();
  /** The insurer's by its account or name, but no amount that was open. */
  const unlikely: Waiting[] = [];
  /** Named where only insurance is paid; and whoever was paid a month. */
  const insurers = new Set(
    events.flatMap((e) =>
      e.is === 'debit' && e.points === 'insurer' && !e.wages
        ? e.names ?? []
        : []
    )
  );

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
    first: string[] = item ? [item] : [],
    /** What it pays too much comes off what is booked next. */
    carry = policy.moneyIn === 'tax' || by === 'known'
  ) => {
    if (amount <= ZERO) return;
    const left = (kind === 'main' ? main : other).take(
      amount,
      first,
      byAccount
    );
    const row: Placed = { ...ref(p), kind, amount: amount - left, by };
    if (row.amount > ZERO) placed.push(item ? { ...row, item } : row);
    // To the staff, more than came in for them so far.
    if (left > ZERO && kind === 'other' && policy.moneyIn === 'staff') {
      placed.push({ ...ref(p), kind, amount: left, by });
      ahead += left;
    } else if (left > ZERO) {
      const kinds = {
        ...(by === 'known' ? { kind } : {}),
        ...(policy.moneyIn === 'staff' ? { kind: 'main' as const } : {}),
        // Linked to an entry that is booked later: for that one.
        ...(by === 'known' && item && row.amount === ZERO ? { item } : {}),
      };
      tooMuch(
        { ...p, amount: left },
        // Linked to what is booked later. What a payment has left once its
        // entry is paid is too much, like any other.
        by === 'known' && row.amount === ZERO,
        carry && kinds
      );
    }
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
  /** All that was too much, if that is the amount. */
  const overThat = (is: (x: Units) => unknown) =>
    over.length && is(overAll()) ? over : undefined;
  const tooMuch = (
    p: DocRef & { amount: Units },
    linked = false,
    carry: false | Omit<NonNullable<Over['carry']>, 'paid' | 'whole'> = false
  ) => {
    const row: Over = { ...ref(p), amount: p.amount, linked };
    if (carry)
      row.carry = {
        ...carry,
        paid: paidBy.get(docKey(p)) ?? p.amount,
        whole: p.amount,
      };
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
      // Money for the staff can be spent beyond what came in for them.
      const carry = policy.moneyIn === 'tax' || b === ZERO;
      for (const p of pool)
        tooMuch(
          p,
          false,
          carry && (policy.moneyIn === 'tax' ? {} : { kind: 'main' })
        );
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
    if (forMain && !forOther)
      return place(e, 'main', amount, 'amount', undefined, undefined, forMain);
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
   * Whole months are the insurance. All else can be a benefit for the staff,
   * also what was paid while nothing was open: it waits (`countRest`).
   */
  const insurance = (
    e: Extract<Event, { is: 'debit' }>,
    amount: Units
  ): void => {
    const a = main.all;
    const b = other.all;
    const waiting: Waiting = {
      ...ref(e),
      amount,
      byAccount: e.byAccount,
      points: e.points,
      wages: e.wages,
      names: e.names,
    };
    if (isBig(halvesOf(waiting))) {
      waiting.big = true;
      for (const n of e.names ?? []) paidMore.add(n);
    }
    if (isInsurers(waiting)) {
      if (!monthsNear(amount, accountOf(waiting))) unlikely.push(waiting);
      return place(e, 'main', amount, 'only', undefined, e.byAccount, [], true);
    }
    if (nearMonth(waiting)) return;
    if (other.fits(amount) && !main.months(amount))
      return place(e, 'other', amount, 'amount', 'received');
    if (a > ZERO && b > ZERO && amount === a + b) {
      place(e, 'main', a, 'all');
      return place(e, 'other', b, 'all');
    }
    pool.push(waiting);
    if (!other.near(amount)) wholeMonths(null);
  };
  /**
   * On social insurance alone, where benefits are too, or somebody is named:
   * the amount says that it is a month's, or that the oldest months are paid
   * with it, all of them or what is on its account. Several of one day on one
   * account are one payment: the bank has a limit, or each half is sent.
   */
  const nearMonth = (p: Waiting): boolean => {
    const day = pool.filter((x) => x !== p && x.date === p.date);
    for (const its of day.length ? [[p], [...day, p]] : [[p]]) {
      const all = sum(its.map((x) => x.amount));
      const months = monthsNear(all, accountOf(p));
      // About as much is open for the staff: it can be that as well.
      if (!months || other.near(all)) continue;
      // Unlike each other: one can be a benefit.
      if (its.some((x) => !isNear(x.amount, p.amount))) continue;
      // Nearly the rest of a month: by chance, perhaps.
      const booked = main.bookedFor(months, accountsOf(p));
      if (all * 2n < booked) {
        p.rest = true;
        continue;
      }
      pool = pool.filter((x) => !its.includes(x));
      const by = other.all > ZERO || pool.length ? 'amount' : 'only';
      for (const x of its) {
        for (const n of x.names ?? []) insurers.add(n);
        place(x, 'main', x.amount, by, undefined, x.byAccount, months, true);
      }
      return true;
    }
    return false;
  };
  /**
   * Once all is read: what waits can be for the staff only up to what came in
   * for them and wasn't paid out. The rest is insurance, the oldest amount
   * first, and said. So nothing is asked about where nothing came in, but for
   * what the entries themselves point to.
   */
  const countRest = () => {
    const asked = pool.filter(isUnlike);
    const those = pool.filter((p) => !asked.includes(p));
    const rest = above(other.all - sum(asked.map((p) => p.amount)));
    const from = placed.length;
    const count = (p: Waiting) => {
      pool = pool.filter((x) => x !== p);
      place(p, 'main', p.amount, 'only', undefined, p.byAccount, [], true);
    };
    const more = (p: Waiting) => p.amount > rest && !isNear(p.amount, rest);
    for (const p of those.filter(more)) count(p);
    // One that can be theirs, or several: the oldest is counted if the others
    // are as much as is theirs.
    for (const p of those.filter((x) => !more(x)))
      if (
        sum(pool.map((x) => (asked.includes(x) ? ZERO : x.amount))) -
          p.amount >=
        rest
      )
        count(p);
    // All that was booked is paid, and most of it by large payments: no
    // benefit is in it. But for a little: none that is more than that.
    const month = main.month?.full ?? ZERO;
    // With health insurance, but to somebody who was never paid more than a
    // benefit is: perhaps what was withheld too much. Counted, and said.
    const strange = new Set(
      unlikely.flatMap((p) =>
        p.names?.length &&
        !p.names.some((n) => paidMore.has(n) || isBig(namedThatDay(n, p)))
          ? [docKey(p)]
          : []
      )
    );
    // One that is said for another reason needs no second sentence.
    const rows = placed.filter(
      (x, i) => i >= from || (strange.has(docKey(x)) && !x.carried && !x.early)
    );
    const large = (row: Placed) => isBig(paidBy.get(docKey(row)) ?? ZERO);
    const paid = !over.length && main.all * 100n <= month * NEAR;
    for (const row of rows) if (!paid || !large(row)) row.unsure = true;
  };
  const monthsNear = (amount: Units, account?: string) =>
    main.near(amount) ?? (account ? main.nearOn(account, amount) : null);
  /** More than a third of a month, for all insurance and all staff. */
  const isBig = (amount: Units) => {
    const month = main.month?.full ?? ZERO;
    return month > ZERO && amount * 100n > month * OF_STAFF;
  };
  /** What this name was paid that day, on whatever account. */
  const namedThatDay = (name: string, p: Waiting) =>
    sum(
      events.map((e) =>
        e.is === 'debit' && e.date === p.date && e.names?.includes(name)
          ? paidBy.get(docKey(e)) ?? ZERO
          : ZERO
      )
    );
  /**
   * On social insurance alone, for less than all staff's part of a month, and
   * unlike the insurance: to somebody who was never paid any, or, without a
   * name, where all its accounts are paid in one entry. It can be a benefit.
   */
  const isUnlike = (p: Waiting) => {
    if (p.points !== 'alone' || p.rest || p.big) return false;
    if (p.names?.length)
      return p.names.every(
        (n) => !paidMore.has(n) && !isBig(namedThatDay(n, p))
      );
    const on = accountOf(p) ?? '';
    const paid = events.filter((e) => e.is === 'debit' && !e.kind);
    return (
      !isBig(halvesOf(p)) &&
      paid.some((e) => e.date < p.date && isOnMore(e, on)) &&
      !paid.some((e) => e.date === p.date && isApart(e, on))
    );
  };
  /**
   * Plainly the insurer's: to somebody who was paid insurance before; on an
   * account that benefits are never on; or on the same day as such a payment,
   * and more than a benefit is. Two halves of a day are one payment. With the
   * wages, what was withheld too much can go back to the staff.
   */
  const isInsurers = (p: Waiting) => {
    if (p.names?.some((n) => insurers.has(n))) return true;
    const big = isBig(halvesOf(p));
    if (p.points === 'alone')
      return big && !p.names?.length && besideInsurers.has(p.date);
    return p.points === 'insurer' && (!p.wages || big);
  };
  /** Places what waits where it pays whole months: the last with some more. */
  const wholeMonths = (
    /** Only one payment alone, made from this day on; else with the last. */
    from: string | null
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
      const months = main.months(all);
      if (!months) continue;
      pool = pool.filter((p) => !these.includes(p));
      for (const p of these)
        place(p, 'main', p.amount, by, undefined, undefined, months, true);
      return true;
    }
    return false;
  };

  /** A payment of just this amount that is entered some days later. */
  const comesLater = (p: Over, now: Event) =>
    policy.moneyIn === 'tax' &&
    events
      .slice(events.indexOf(now) + 1)
      .some(
        (x) =>
          x.is === 'owed' &&
          x.amount === p.amount &&
          monthBefore(x.date) <= p.date
      );
  const mayCarry = ({ carry }: Over, e: Extract<Event, { is: 'owed' }>) =>
    !!carry &&
    (!carry.kind || carry.kind === e.kind) &&
    (!carry.item || carry.item === e.item);
  /** What was paid too much comes off this: its own payment, then the oldest. */
  const carryOver = (
    e: Extract<Event, { is: 'owed' }>,
    its: Open,
    from: string
  ) => {
    const it = its.items.find((i) => i.item === e.item);
    if (!it) return;
    const those = over.filter((p) => mayCarry(p, e) && !comesLater(p, e));
    // Insurance and the fee: made for this month, with a small difference.
    // Most of the payment, as it can have paid an older rest first.
    // Or for what is booked on the accounts it was made on, one by one.
    const own = (p: Over) => {
      const { date, carry } = p;
      const on = paidOn.get(docKey(p)) ?? [];
      const booked = sum(on.map((a) => it.booked.get(a) ?? ZERO));
      return (
        policy.moneyIn === 'staff' &&
        date >= from &&
        !!carry &&
        carry.whole * 2n > carry.paid &&
        [carry.whole, carry.paid, ofDay(p)].some(
          (x) => isNear(x, it.full) || isNear(x, booked)
        )
      );
    };
    const rest = those.filter((p) => !own(p));
    const all = sum(rest.map((p) => p.amount));
    // A month that its own payment paid needs no word for a small difference.
    const paid = those.some(own);
    const little = (x: Units) => paid && x * 100n <= it.full * NEAR;
    for (const p of [...those.filter(own), ...rest]) {
      const x = least(p.amount, it.open);
      if (x <= ZERO) break;
      const row: Placed = { ...ref(p), kind: e.kind, amount: x, by: 'only' };
      if (rest.includes(p)) {
        // Little by little: said once it adds up to one in a hundred.
        if (all * 100n >= (p.carry?.paid ?? ZERO) && !little(x))
          row.carried = e.item;
        its.take(x, [e.item], undefined, row);
      } else {
        // The month's first entry had only a part of it.
        const same = (y: Placed) => docKey(y) === docKey(p);
        for (const r of it.rows) {
          if (same(r) || little(r.amount)) delete r.carried;
        }
        it.rows = it.rows.filter((y) => !same(y));
        its.take(x, [e.item]);
      }
      placed.push(row);
      p.amount -= x;
    }
    over = over.filter((p) => p.amount > ZERO);
  };

  for (const e of events) {
    if (e.is === 'owed') {
      const its = e.kind === 'main' ? main : other;
      const it = () => its.items.find((i) => i.item === e.item);
      const due = (it()?.open ?? ZERO) + e.amount;
      its.add(e.item, e.amount, e.byAccount, e.due);
      // Paid some days before its entry: one payment of the same amount. Not
      // several that come to it by chance, nor one of long ago.
      const from = monthBefore(e.date);
      const placedBefore = placed.length;
      if (policy.paidAhead && e.kind === 'main') {
        const early = pool.filter((p) => p.date >= from);
        const sure = early.filter(isInsurers);
        pool = pool.filter((p) => !sure.includes(p));
        for (const p of sure)
          place(p, 'main', p.amount, 'only', undefined, p.byAccount, [], true);
        // Each account can have been paid by itself.
        if (sure.length || !wholeMonths(from))
          for (const p of early) if (pool.includes(p)) nearMonth(p);
      }
      const same = [e.amount, it()?.open ?? ZERO, its.all];
      const early = over.find(
        (p) =>
          same.includes(p.amount) &&
          (p.linked || p.date >= from) &&
          (!p.carry || mayCarry(p, e))
      );
      for (const p of takeOver(early ? [early] : []))
        place(p, e.kind, p.amount, 'only', e.item);
      // Insurance and the union fee are often paid in their own month (the
      // payroll's, or its entry's) before that is entered: no word. Tax isn't.
      const ownMonth = (r: DocRef) =>
        policy.moneyIn === 'staff' &&
        [e.date.slice(0, 7), e.item].includes(r.date.slice(0, 7));
      // Only what went to this item: the rest was for what was open before.
      let part = due - (it()?.open ?? ZERO);
      for (const r of placed.slice(placedBefore).reverse()) {
        const x = least(r.amount, part);
        part -= x;
        const linked = early?.linked && docKey(early) === docKey(r);
        if (x === ZERO || linked || ownMonth(r)) continue;
        if (x < r.amount) placed.push({ ...r, amount: r.amount - x });
        r.amount = x;
        r.early = e.item;
      }
      carryOver(e, its, from);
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
        policy.moneyIn === 'tax'
          ? excess
          : overThat((x) => x === amount) ??
            excess.filter((x) => x.carry && x.amount === amount).slice(0, 1);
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
  if (policy.paidAhead) countRest();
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
