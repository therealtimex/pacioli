/**
 * Wage tax (3335), insurance (3383 to 3386) and the union fee (3382) in the
 * tax calendar (issues 235, 410).
 *
 * Each account also has money of another kind on it: tax withheld from
 * anything but wages, or a benefit for the staff. All of it is listed, and a
 * payment counts for one kind only where the books tell (kindsOnAccount.ts).
 * What they don't tell is asked: the item shows the higher amount and names
 * the lower.
 */
import type { Fyo } from 'fyo';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import type { TaxDoc } from '../../tools/taxLedger';
import { payrollCreditOf, PIT_RETURN_FORM_FROM } from '../../tools/pitReturn';
import { Units, ZERO } from '../../decimal';
import {
  addMonths,
  allocate,
  Correction,
  creditBalance,
  DateUsed,
  dayBefore,
  Layer,
  LedgerDoc,
  ledgerDocs,
  money,
  monthEnd,
  netCredit,
  Obligation,
  obligation,
  Payment,
  payPartWith,
  quarterOf,
  quarterSpan,
  sum,
  unpaidOf,
} from './common';
import {
  docKey,
  DocRef,
  Event,
  Kind,
  PAID_IN,
  Placed,
  OPENING,
  Points,
  splitKinds,
  takenOff,
} from './kindsOnAccount';

export interface PayrollQueue {
  key: string;
  kind: string;
  accounts: string[];
  group: 'month' | 'quarter';
  layer: Layer;
  source: string;
  dateOf: (periodEnd: string) => DateUsed;
  /** What else is on the account: other tax, or money for the staff. */
  other: 'tax' | 'staff';
  /** Whom it is paid to: the insurer, the union, the tax office. */
  to: string;
  /** A benefit can be paid out before its money comes in (insurance). */
  paidAhead?: boolean;
  /** Of these accounts, the one that benefits are booked on too: 3383. */
  benefits?: string;
  /** `other` tax: the VAT period of a month, which it is declared with. */
  otherPeriod?: (month: string) => {
    key: string;
    from: string;
    to: string;
    date: DateUsed;
  };
}

export interface PayrollBooks {
  fyo: Fyo;
  /** The day the calendar's list begins, and its last day. */
  win: string;
  asOf: string;
  currency: string;
  /** The accounts of wages and other pay: 3341, 3348. */
  wages: Set<string>;
  /** 421 and below: profit. */
  profit: Set<string>;
  /** 411 to 421. */
  equity: Set<string>;
  /** Income and costs: an opening balance has none. */
  results: Set<string>;
  /** The day of the first entry in the books. */
  firstDay: string;
  /** Costs: a debit against one is a correction. */
  costs: Set<string>;
  bankOrCash: Set<string>;
  /** Fines and interest for paying late: 3339. */
  fines: Set<string>;
  /** Only suppliers: anybody else that a line names can be staff. */
  suppliers: Set<string>;
  payPart: ReturnType<typeof payPartWith>;
  /** The same for entries before the list, which nothing is said about. */
  earlyPart: ReturnType<typeof payPartWith>;
}

export interface PayrollAnswer {
  obligations: Obligation[];
  overpaid: Units;
  tie: {
    queue: string;
    accounts: string[];
    balance: Units;
    unpaid: Units;
    notPlaced: Units;
    toComeIn: Units;
  };
  issues: Record<string, unknown>[];
}

type Slice = { o: Obligation; amount: Units };

const above = (x: Units) => (x > ZERO ? x : ZERO);
const least = (a: Units, b: Units) => (a < b ? a : b);
const ref = (d: DocRef): DocRef => ({
  schemaName: d.schemaName,
  name: d.name,
  date: d.date,
});

/** Debit less credit of the document on every other account. */
function othersOf(doc: LedgerDoc, accounts: string[]) {
  const net = new Map<string, Units>();
  for (const r of doc.rows)
    if (!accounts.includes(r.account))
      net.set(r.account, (net.get(r.account) ?? ZERO) + r.debit - r.credit);
  for (const [a, x] of net) if (x === ZERO) net.delete(a);
  return net;
}

export async function payrollQueue(
  books: PayrollBooks,
  q: PayrollQueue
): Promise<PayrollAnswer> {
  const { fyo, asOf, currency } = books;
  // From the first day of the quarter that the window begins in: what was
  // withheld in it before the window, and what was paid of it, belong
  // together. All before that day is in the opening.
  const start =
    q.group === 'quarter'
      ? quarterSpan(quarterOf(books.win.slice(0, 7))).from
      : books.win;
  // Which payment was for what is read from the account's first entry on, so
  // that an answer doesn't change as the list moves on.
  const docs = await ledgerDocs(fyo, q.accounts, '0000-01-01', asOf);
  const openingDocs = await openingEntries(books, docs);

  const main = new Map<string, Obligation>();
  const others = new Map<string, Obligation>();
  const late = new Map<string, string[]>();
  /** Tax of a quarter's last month whose day of payment nobody gave. */
  const noDay = new Map<
    Obligation,
    { month: string; next: string; net: Units }
  >();
  const events: Event[] = [];
  /** Payments whose kind only a link can tell. */
  const toLink: Event[] = [];
  /** Which item an entry booked, for a payment linked to it. */
  const booked = new Map<string, { kind: Kind; item: string }>();
  /** Of a debit: money first, then what other accounts took. */
  const parts = new Map<string, { pay: Units; why: string }>();

  /** All that was booked before the list, as one item. */
  let openingAmount = ZERO;
  /** Of it, from opening entries: they don't say for which period. */
  let carriedIn = ZERO;

  const item = (
    of: Map<string, Obligation>,
    id: string,
    amount: Units,
    make: () => Omit<
      Parameters<typeof obligation>[0],
      'id' | 'country' | 'accounts' | 'currency' | 'method' | 'layer' | 'queue'
    >
  ) => {
    let o = of.get(id);
    if (!o) {
      o = obligation({
        ...make(),
        id: `${q.key}-${id}`,
        country: 'VN',
        accounts: q.accounts,
        currency,
        method: 'ledgerMovement',
        layer: q.layer,
        queue: q.key,
      });
      of.set(id, o);
    }
    o.amount = (o.amount ?? ZERO) + amount;
    return o;
  };
  const running = (to: string) => (to <= asOf ? 'owed' : 'accruing');

  for (const doc of docs) {
    const net = sum(q.accounts.map((a) => netCredit(doc, a)));
    const byAccount = new Map(
      q.accounts.map((a) => {
        const x = netCredit(doc, a);
        return [a, x < ZERO ? -x : x];
      })
    );
    const other = othersOf(doc, q.accounts);
    if (net > ZERO && openingDocs.has(doc.name)) {
      openingAmount += net;
      carriedIn += net;
      owe(doc, 'main', OPENING, net, null, byAccount);
    } else if (net > ZERO) {
      // Tax by the day of payment (issue 446), insurance by the month of work.
      const by = q.other === 'tax' ? 'payment' : 'period';
      const w = await wagesOf(books, doc, net, other, by);
      const debited = [...other.values()].every((x) => x > ZERO);
      const fromMoney = sum(
        [...other]
          .filter(([a]) => books.bankOrCash.has(a))
          .map(([, x]) => above(x))
      );
      const share =
        q.other === 'staff' &&
        other.size > 0 &&
        fromMoney === ZERO &&
        [...other.values()].some((x) => x > ZERO);
      if (w || share) {
        const { month, posted } = w ?? {
          month: doc.date.slice(0, 7),
          posted: doc.date.slice(0, 7),
        };
        const key = q.group === 'quarter' ? quarterOf(month) : month;
        const span =
          q.group === 'quarter'
            ? quarterSpan(key)
            : { from: `${key}-01`, to: monthEnd(key) };
        if (doc.date < start) {
          openingAmount += net;
          owe(doc, 'main', key, net, null, byAccount);
          continue;
        }
        if (posted > month) late.set(key, [...(late.get(key) ?? []), doc.name]);
        const o = item(main, key, net, () => ({
          kind: q.kind,
          label: `${q.kind} ${key}`,
          period: span,
          amount: ZERO,
          basis: running(span.to),
          source: q.source,
          date: q.dateOf(span.to),
        }));
        owe(doc, 'main', key, net, o.date.used, byAccount);
        const next = addMonths(month, 1);
        if (by === 'payment' && w && w.monthFrom !== 'paymentDay')
          if (quarterOf(next) !== key)
            noDay.set(o, {
              month,
              next,
              net: (noDay.get(o)?.net ?? ZERO) + net,
            });
      } else if (debited && fromMoney > ZERO) {
        // From the bank; what is above it came from other accounts.
        const came = least(net, fromMoney);
        events.push({ ...ref(doc), is: 'moneyIn', amount: came });
        if (net > came) oweOther(doc, net - came, other, byAccount);
      } else oweOther(doc, net, other, byAccount);
    } else if (net < ZERO) took(doc, -net, other, byAccount);
  }

  // Once all is read: a payment can be linked to an entry of a later day.
  for (const e of toLink) Object.assign(e, await linkedKind(fyo, e, booked));

  function owe(
    doc: DocRef,
    kind: Kind,
    id: string,
    amount: Units,
    due: string | null,
    byAccount: Map<string, Units>
  ) {
    events.push({
      ...ref(doc),
      is: 'owed',
      kind,
      item: id,
      amount,
      due,
      byAccount,
    });
    booked.set(docKey(doc), { kind, item: id });
  }

  /** Neither wages nor money that came in. */
  function oweOther(
    doc: LedgerDoc,
    amount: Units,
    other: Map<string, Units>,
    byAccount: Map<string, Units>
  ) {
    const month = doc.date.slice(0, 7);
    if (!q.otherPeriod) {
      if (doc.date < start) {
        openingAmount += amount;
        return owe(doc, 'main', month, amount, null, byAccount);
      }
      const span = { from: `${month}-01`, to: monthEnd(month) };
      const o = item(main, month, amount, () => ({
        kind: q.kind,
        label: `${q.kind} ${month}`,
        period: span,
        amount: ZERO,
        basis: running(span.to),
        source: q.source,
        date: q.dateOf(span.to),
      }));
      return owe(doc, 'main', month, amount, o.date.used, byAccount);
    }
    const p = q.otherPeriod(month);
    const taken = [...other].filter(([, x]) => x > ZERO).map(([a]) => a);
    const profit = taken.length > 0 && taken.every((a) => books.profit.has(a));
    const id = `${profit ? 'profit' : 'other'}-${p.key}`;
    const o = item(others, id, amount, () => ({
      kind: profit ? 'tax on profit withheld' : 'income tax withheld',
      label: profit
        ? `Tax on profit, ${p.key}`
        : `Income tax withheld, not booked with wages, ${p.key}`,
      period: { from: p.from, to: p.to },
      amount: ZERO,
      basis: running(p.to),
      source: `${q.source}: entries without 334`,
      date: p.date,
    }));
    const wages = quarterOf(month);
    const later = q.dateOf(quarterSpan(wages).to).used;
    if (!profit && p.date.used && later && later > p.date.used) {
      o.overdueAfter = later;
      say(
        o,
        `Due ${p.date.used} if it is tax on other income. If it is tax on wages, with the quarter’s (${wages}), by ${later}.`
      );
    }
    owe(doc, 'other', id, amount, p.date.used, byAccount);
  }

  function took(
    doc: LedgerDoc,
    debit: Units,
    other: Map<string, Units>,
    byAccount: Map<string, Units>
  ) {
    const credited = (of: Set<string>) =>
      sum([...other].filter(([a]) => of.has(a)).map(([, x]) => above(-x)));
    const wages = least(debit, credited(books.wages));
    let left = debit;
    if (wages > ZERO && q.other === 'staff') {
      // Claimed from the insurer for the staff, or withheld too much.
      events.push({ ...ref(doc), is: 'claim', amount: wages });
      left -= wages;
      if (left === ZERO) return;
    }
    const p = (doc.date < start ? books.earlyPart : books.payPart)(
      doc,
      q.accounts,
      null
    );
    // One transfer for two taxes, or for wages and insurance: all of it is
    // paid, as nothing in the entry but money is credited.
    const together =
      p.mixed.length > 0 &&
      [...other].every(([a, x]) => x > ZERO || books.bankOrCash.has(a)) &&
      credited(books.bankOrCash) >= debit;
    parts.set(docKey(doc), {
      pay: together ? left : least(p.pay, left),
      why: `debited against ${p.mixed.join(', ') || 'other accounts'}`,
    });
    const known: { kind?: Kind; item?: string } =
      q.other === 'tax' && wages > ZERO
        ? { kind: 'main' }
        : q.other === 'tax' && credited(books.profit) > ZERO
        ? { kind: 'other' }
        : q.other === 'staff' && credited(books.costs) > ZERO
        ? { kind: 'main' }
        : {};
    const event: Event = {
      ...ref(doc),
      is: 'debit',
      amount: left,
      byAccount,
      ...known,
      ...(q.paidAhead ? pointsTo(doc, other) : {}),
    };
    events.push(event);
    if (!known.kind) toLink.push(event);
  }

  /** Benefits are on 3383 alone, and interest is only for the insurer. */
  function pointsTo(doc: LedgerDoc, other: Map<string, Units>) {
    const paidOn = (of: Set<string>) =>
      [...other].some(([a, x]) => x > ZERO && of.has(a));
    const points: Points =
      paidOn(books.fines) ||
      q.accounts.some((a) => a !== q.benefits && netCredit(doc, a) < ZERO)
        ? 'insurer'
        : 'alone';
    const names = doc.rows.flatMap((r) =>
      r.party && q.accounts.includes(r.account) && !books.suppliers.has(r.party)
        ? [r.party]
        : []
    );
    return { points, names, wages: paidOn(books.wages) };
  }

  // All of it is one balance, of the day the books began: its last month or
  // quarter is due as the law says, and what is older was due before.
  const began =
    carriedIn > ZERO && carriedIn === openingAmount
      ? docs.find((d) => openingDocs.has(d.name))!.date
      : null;
  const before = began ?? start;
  const eve = dayBefore(before);
  const ends =
    q.group === 'quarter' ? quarterSpan(quarterOf(eve)).to : monthEnd(eve);
  const due = began && eve === ends ? q.dateOf(eve) : null;
  const opening =
    openingAmount > ZERO
      ? obligation({
          id: `${q.key}-opening`,
          kind: q.kind,
          label: `${q.kind} owed before ${before}`,
          country: 'VN',
          period: null,
          accounts: q.accounts,
          amount: openingAmount,
          currency,
          basis: 'owed',
          method: 'ledgerMovement',
          source: `${q.source}: the balance on ${eve}`,
          date: due?.used
            ? due
            : {
                used: null,
                basis: 'none',
                reason: 'an earlier period: its due day is not read here',
              },
          layer: q.layer,
          queue: q.key,
        })
      : null;

  // On one day: booked, claimed, paid, and last what came in.
  const turn = { owed: 1, claim: 2, debit: 3, moneyIn: 4 };
  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      turn[a.is] - turn[b.is] ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
  );
  const split = splitKinds(events, {
    moneyIn: q.other,
    paidAhead: !!q.paidAhead,
  });

  const list = inOrder([...main.values()]);
  for (const [key, names] of late) {
    const o = main.get(key);
    if (o) o.extra = { ...(o.extra ?? {}), latePostings: names };
  }
  const paidIn = sum(split.paidIn.map((x) => x.amount));
  if (paidIn > ZERO) {
    const from = split.paidIn.map((x) => `${x.name} (${x.date})`).join(', ');
    say(
      item(others, PAID_IN, paidIn, () => ({
        kind: 'income tax paid in',
        label: 'Paid in on the tax account',
        period: null,
        amount: ZERO,
        basis: 'owed',
        source: `${q.source}: money that came in`,
        date: {
          used: null,
          basis: 'none',
          reason: 'it isn’t known what it is',
        },
      })),
      `What is the money that came in with ${from}, ${money(
        paidIn
      )}? If staff paid in tax for the year, it is to be paid to the tax office. If the tax office gave tax back, nothing is to pay.`
    );
  }
  settleMain(opening, list, split.placed, parts, carriedIn > ZERO);
  sayRounded(opening ? [opening, ...list] : list, split.rounded);
  settleOther(others, split.placed, parts);
  // What was paid before the list isn't in it: the opening is what was open
  // then, and an item settled by then is gone.
  const wasOpen = opening && opensWith(opening, start);
  if (opening && carriedIn > ZERO && unpaidOf(opening) > ZERO)
    say(
      opening,
      `${money(
        unpaidOf(opening)
      )} is still open from the opening balance, and the books don’t say for which period. A payment of just what a later period came to counts for that period. Ask the owner whether the payment slips, or ${
        q.to
      }, say that it is still owed.`
    );
  for (const [id, o] of others)
    if (o.period && o.period.to < start && unpaidOf(o) === ZERO)
      others.delete(id);
  const rest = inOrder([...others.values()]);
  if (q.other === 'staff' && split.other > ZERO)
    rest.push(
      say(
        item(others, 'received', split.other, () => ({
          kind: 'received for staff',
          label: `Received from ${q.to}`,
          period: null,
          amount: ZERO,
          basis: 'owed',
          source: `${q.source}: money that came in`,
          date: {
            used: null,
            basis: 'none',
            reason: `not owed to ${q.to}`,
          },
        })),
        q.paidAhead
          ? 'What you received for staff and haven’t paid out belongs to them. Pay it to them, or ask the insurer if someone isn’t entitled to it. It doesn’t lower the insurance you owe, and it isn’t income.'
          : 'Support received from the union for staff and not spent yet. It doesn’t lower the union fee you owe.'
      )
    );

  const mine = [...(opening && wasOpen ? [opening] : []), ...list];
  const all = [...mine, ...rest];
  const itsItem = (kind: Kind, id: string) =>
    kind === 'main' ? main.get(id) ?? opening : others.get(id);
  const lastEntry = new Map<Obligation, string>();
  for (const e of events) {
    const o = e.is === 'owed' ? itsItem(e.kind, e.item) : null;
    if (o) lastEntry.set(o, e.date);
  }
  const issues = askWhatFor(q, mine, rest, split);
  sayEarly(mine, rest, split.placed, lastEntry, itsItem, q.paidAhead);
  countOnce(all, split.twice);
  // Issue 446, for the last month of a quarter only, while it is to be paid.
  for (const [o, { month, next, net }] of noDay)
    if (unpaidOf(o) > ZERO) {
      const listed = quarterOf(month);
      // Before the form that Pacioli has, its return can't ask for the day.
      const how =
        listed < quarterOf(PIT_RETURN_FORM_FROM.slice(0, 7))
          ? `Pacioli makes no return for ${listed}. Compare the day of payment on the bank slip or cash voucher with the return as it was filed, and ask the accountant.`
          : 'Go by the return, which asks for the day.';
      say(
        o,
        `${money(
          net
        )} counts here as paid in ${month}. If that salary was paid in ${next}, its tax belongs to ${quarterOf(
          next
        )}. ${how}`
      );
    }

  let balance = ZERO;
  for (const a of q.accounts) balance += await creditBalance(fyo, a, asOf);
  const tie = {
    queue: q.key,
    accounts: q.accounts,
    balance,
    unpaid: sum(all.map(unpaidOf)),
    notPlaced: sum(split.notPlaced.map((p) => p.amount)),
    toComeIn: sum(split.claims.map((c) => c.amount)) + split.ahead,
  };
  const over = sum(split.over.map((x) => x.amount));
  const listed = tie.unpaid - over - tie.notPlaced - tie.toComeIn;
  if (listed !== balance)
    issues.push({
      code: 'TAX_ACCOUNT_DIFFERS',
      queue: q.key,
      balance: money(balance),
      listed: money(listed),
      message: `The accounts of ${q.kind} have ${money(
        balance
      )}, and what is listed here comes to ${money(
        listed
      )}. An amount to pay here can be wrong: ask the accountant before the owner pays it.`,
    });
  return { obligations: all, overpaid: over, tie, issues };
}

/** Takes off it what was paid before `start`; whether anything is left. */
function opensWith(o: Obligation, start: string): boolean {
  const early = (x: { date: string }) => x.date < start;
  const paid = sum(o.payments.filter(early).map((p) => p.amount));
  const corrected = sum(o.corrections.filter(early).map((c) => c.amount));
  o.amount = (o.amount ?? ZERO) - paid - corrected;
  o.paid -= paid;
  o.corrected -= corrected;
  o.payments = o.payments.filter((p) => !early(p));
  o.corrections = o.corrections.filter((c) => !early(c));
  return o.amount > ZERO;
}

/** The insurer's notices round otherwise than the payroll: said once. */
function sayRounded(list: Obligation[], rounded: Units) {
  const rests = list.filter((o) => {
    const x = unpaidOf(o);
    return x > ZERO && x <= rounded && o.payments.length > 0;
  });
  for (const o of rests) o.overdueAfter = '9999-12-31';
  if (rests.length)
    say(
      rests[rests.length - 1],
      `Up to now ${money(
        rounded
      )} less was paid than the payroll says, a little for each month. Have the accountant compare the insurer’s notices with the payroll.`
    );
}

const inOrder = (its: Obligation[]) =>
  its.sort(
    (a, b) =>
      (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
      a.id.localeCompare(b.id)
  );

/** Adds a question that the amount depends on. */
function say(o: Obligation, words: string): Obligation {
  const ask = (o.extra?.ask as string[] | undefined) ?? [];
  if (!ask.includes(words))
    o.extra = { ...(o.extra ?? {}), ask: [...ask, words] };
  return o;
}

/** The month of a payroll entry: any account of 334 in it makes it one. */
async function wagesOf(
  books: PayrollBooks,
  doc: LedgerDoc,
  net: Units,
  other: Map<string, Units>,
  by: 'payment' | 'period'
) {
  const taxDoc: TaxDoc = {
    ...ref(doc),
    owed: net,
    other,
    payableParties: new Set(),
    opening: false,
    exchange: new Set(),
  };
  for (const a of other.keys())
    if (books.wages.has(a)) return payrollCreditOf(books.fyo, taxDoc, a, by);
  return null;
}

/**
 * Entries that carry a balance in: marked so, or the trial balance entered as
 * an ordinary entry on the books' first day: it credits equity, and has no
 * income or cost.
 */
async function openingEntries(
  { fyo, firstDay, equity, results }: PayrollBooks,
  docs: LedgerDoc[]
) {
  const entries = docs.filter((d) => d.schemaName === 'JournalEntry');
  const names = entries.map((d) => d.name);
  const has = (d: LedgerDoc, of: Set<string>, credited = false) =>
    d.rows.some((r) => of.has(r.account) && (!credited || r.credit > r.debit));
  const found = new Set(
    entries
      .filter(
        (d) => d.date === firstDay && has(d, equity, true) && !has(d, results)
      )
      .map((d) => d.name)
  );
  for (let i = 0; i < names.length; i += 500)
    for (const h of (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'entryType'],
      filters: { name: ['in', names.slice(i, i + 500)] } as never,
    })) as { name: string; entryType?: string }[])
      if (h.entryType === OPENING_ENTRY_TYPE) found.add(h.name);
  return found;
}

/** What a payment is for by its links, when they all say the same. */
async function linkedKind(
  fyo: Fyo,
  doc: DocRef,
  booked: Map<string, { kind: Kind; item: string }>
): Promise<{ kind?: Kind; item?: string }> {
  if (doc.schemaName !== 'JournalEntry') return {};
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['linkedType', 'linkedName'],
    filters: { parent: doc.name },
  })) as { linkedType: string; linkedName: string }[];
  const kinds = new Set<Kind>();
  const items = new Set<string>();
  for (const l of links) {
    const at = booked.get(
      docKey({ schemaName: l.linkedType, name: l.linkedName, date: '' })
    );
    if (at) {
      kinds.add(at.kind);
      items.add(at.item);
    }
  }
  if (kinds.size !== 1) return {};
  const [kind] = kinds;
  return items.size === 1 ? { kind, item: [...items][0] } : { kind };
}

type Parts = Map<string, { pay: Units; why: string }>;

/** A debit's part for one kind, as money and as a correction. */
function moneyAndRest(rows: Placed[], parts: Parts) {
  const payments: (Payment & { item?: string })[] = [];
  const corrections: (Correction & { item?: string })[] = [];
  for (const r of rows) {
    const p = parts.get(docKey(r));
    const pay = least(r.amount, p?.pay ?? r.amount);
    if (p) p.pay -= pay;
    const last = payments[payments.length - 1];
    if (pay > ZERO)
      if (last && docKey(last) === docKey(r) && last.item === r.item)
        last.amount += pay;
      else
        payments.push({
          ...ref(r),
          amount: pay,
          ...(r.item ? { item: r.item } : {}),
          ...(r.by === 'amount' ? { counted: 'by its amount' as const } : {}),
        });
    if (r.amount > pay)
      corrections.push({
        ...ref(r),
        amount: r.amount - pay,
        why: p?.why ?? '',
        ...(r.item ? { item: r.item } : {}),
      });
  }
  return { payments, corrections };
}

function settleMain(
  opening: Obligation | null,
  list: Obligation[],
  placed: Placed[],
  parts: Parts,
  /** The opening balance can't be told apart by period. */
  carriedIn: boolean
) {
  // Oldest first, as the tax office and the insurer count it.
  const rows = placed
    .filter((p) => p.kind === 'main')
    .map((p) => ({ ...p, item: undefined }))
    .sort((a, b) => docKey(a).localeCompare(docKey(b)));
  const { payments, corrections } = moneyAndRest(rows, parts);
  if (!opening || !carriedIn)
    return allocate(opening, list, payments, corrections);
  // A payment of just what a listed period comes to was for that period, not
  // for what was open from before the list.
  const rest: Payment[] = [];
  const exact = new Set<Obligation>();
  for (const p of payments) {
    const o = list.find(
      (x) =>
        !exact.has(x) && x.amount === p.amount && p.date >= (x.period?.to ?? '')
    );
    if (!o) rest.push(p);
    else {
      exact.add(o);
      allocate(null, [o], [p], []);
    }
  }
  return allocate(opening, list, rest, corrections);
}

function settleOther(
  others: Map<string, Obligation>,
  placed: Placed[],
  parts: Parts
) {
  const list = [...others.values()];
  const { payments, corrections } = moneyAndRest(
    placed.filter((p) => p.kind === 'other'),
    parts
  );
  const settle = <T extends { item?: string; amount: Units }>(
    x: T,
    by: (its: Obligation[], row: T) => Units
  ) => {
    const own = x.item ? others.get(x.item) : undefined;
    const row = { ...x };
    delete row.item;
    const left = own ? by([own], row) : x.amount;
    if (left > ZERO) by(list, { ...row, amount: left });
  };
  for (const p of payments)
    settle(p, (its, row) => allocate(null, its, [row], []).overpaid);
  for (const c of corrections)
    settle(c, (its, row) => allocate(null, its, [], [row]).overpaid);
}

/** `amount` off the oldest that is open, each its part of `room`. */
function slices(
  its: Obligation[],
  room: Map<Obligation, Units>,
  amount: Units
): Slice[] {
  let left = amount;
  const got: Slice[] = [];
  for (const o of its) {
    const x = least(left, room.get(o) ?? unpaidOf(o));
    if (x <= ZERO) continue;
    room.set(o, (room.get(o) ?? unpaidOf(o)) - x);
    left -= x;
    got.push({ o, amount: x });
  }
  return got;
}

/**
 * Paid before its entry, and counted by the amount alone. Payments go on the
 * oldest amounts first: so the part that is counted this way is on the last
 * ones that the payment reached, and these can be older than the payment.
 */
function sayEarly(
  mine: Obligation[],
  others: Obligation[],
  placed: Placed[],
  /** The day of the last entry that booked it. */
  lastEntry: Map<Obligation, string>,
  itsItem: (kind: Kind, id: string) => Obligation | null | undefined,
  /** Insurance can be some hundredths off. */
  nearly?: boolean
) {
  /** Of each payment on it, what can have been for something else: once. */
  const most = new Map<Obligation, Map<string, Units>>();
  const canBeOther = (o: Obligation, p: Payment, x: Units) => {
    const its = most.get(o) ?? new Map<string, Units>();
    const had = its.get(docKey(p)) ?? ZERO;
    most.set(o, its.set(docKey(p), least(had + x, p.amount)));
  };
  // A month or quarter in several entries took it in parts: one sentence.
  const rows: Placed[] = [];
  for (const e of placed) {
    const same = rows.find(
      (x) => e.carried && x.carried === e.carried && docKey(x) === docKey(e)
    );
    if (same) same.amount += e.amount;
    else rows.push({ ...e });
  }
  for (const e of rows) {
    const id = e.early ?? e.carried;
    if (!id) continue;
    let left = e.amount;
    // What was too much comes off its own item, not the last one it reached.
    const its = e.carried ? itsItem(e.kind, e.carried) : null;
    const at = its?.payments.some((x) => docKey(x) === docKey(e))
      ? [its]
      : null;
    for (const o of at ?? [...(e.kind === 'main' ? mine : others)].reverse()) {
      const p = o.payments.find((x) => docKey(x) === docKey(e));
      if (!p || left <= ZERO) continue;
      const x = least(left, p.amount);
      left -= x;
      const what = `The payment of ${p.date} (${p.name}, ${money(x)})`;
      const later = itsItem(e.kind, id);
      const then = `${money(unpaidOf(o) + x)} is left to pay`;
      // finance-architect's words. Of an older month: what it was booked for
      // later has the payment then, so the two never add up.
      if (e.carried)
        say(
          o,
          `${p.name} of ${p.date} paid more than was open then, and ${money(
            x
          )} of it is taken off here. If it was for an amount that was never booked, ${then}.`
        );
      else
        say(
          o,
          (lastEntry.get(o) ?? '') > p.date || !later
            ? `${what} was made before this was booked. It is counted here because the amount is the same${
                nearly ? ', or nearly' : ''
              }. If it was for something else, ${then}.`
            : `${what} is counted here, because the oldest amount is paid first. It is ${
                nearly ? 'about' : 'just'
              } what was booked later for ${
                later.label
              }. If it wasn’t for this, ${then} here. If it was for ${
                later.label
              }, it counts there instead.`
        );
      canBeOther(o, p, x);
    }
  }
  // All insurance on one account: a benefit can be among these. Said once.
  const unsure = rows.filter((e) => e.unsure);
  let last: Obligation | null = null;
  for (const o of unsure.length ? mine : []) {
    const its = o.payments.filter(
      (p) =>
        unsure.some((e) => docKey(e) === docKey(p)) &&
        // Said here already, as paid too much or early.
        !most.get(o)?.has(docKey(p))
    );
    if (!its.length) continue;
    for (const p of its) canBeOther(o, p, p.amount);
    last = o;
  }
  if (last) {
    const all = new Map(unsure.map((e) => [docKey(e), e]));
    const [first, ...more] = [...all.values()];
    const end = more[more.length - 1];
    say(
      last,
      `${
        end
          ? `${all.size} payments from ${first.date} (${first.name}) to ${end.date} (${end.name}) are`
          : `The payment of ${first.date} (${first.name}) is`
      } counted as insurance, the oldest amount first, though the ${
        end ? 'amounts don’t' : 'amount doesn’t'
      } fit what was open then. If it was for staff, such as sick pay or money given back to them, so much more is left to pay.`
    );
  }
  for (const [o, its] of most)
    o.extra = {
      ...o.extra,
      unpaidAtMost: money(unpaidOf(o) + sum([...its.values()])),
    };
}

/** The questions, each with what would then be left to pay. */
function askWhatFor(
  q: PayrollQueue,
  mine: Obligation[],
  others: Obligation[],
  split: ReturnType<typeof splitKinds>
): Record<string, unknown>[] {
  const room = new Map<Obligation, Units>();
  const issues: Record<string, unknown>[] = [];
  const left = (s: Slice) => {
    const x = unpaidOf(s.o) - s.amount;
    return `${x > ZERO ? money(x) : 'nothing'} is`;
  };
  for (const p of split.notPlaced) {
    const what = `the payment of ${p.date} (${p.name}, ${money(p.amount)})`;
    const a = slices(mine, room, p.amount);
    const b = slices(others, room, p.amount);
    const names = (its: Slice[]) => its.map((s) => s.o.label).join(', ');
    if (q.other === 'tax') {
      for (const [here, there] of [
        [a, b],
        [b, a],
      ])
        for (const s of here)
          say(
            s.o,
            `Was ${what} for this, or for ${names(
              there
            )}? Ask the owner what the payment slip says. If it was for this, ${left(
              s
            )} left to pay.`
          );
    } else {
      for (const s of b)
        say(s.o, `Was ${what} paid to staff? If so, ${left(s)} still theirs.`);
      // Once, on the oldest one, also when it would pay several months. Of
      // several payments below, as each amount depends on the others.
      if (a.length && split.notPlaced.length === 1)
        say(
          a[0].o,
          `Did ${what} go to ${q.to}, or was it ${
            q.paidAhead ? 'a benefit for staff' : 'spent on staff'
          }? Ask the owner. If it went to ${q.to}, ${a
            .map(
              (s) =>
                `${left(s)} left to pay${
                  a.length > 1 ? ` of ${s.o.label}` : ''
                }`
            )
            .join(', and ')}.`
        );
    }
  }
  const oldest = mine.find((o) => unpaidOf(o) > ZERO);
  if (q.other === 'staff' && oldest && split.notPlaced.length > 1) {
    const each = split.notPlaced.map(
      (p) => `${p.date} (${p.name}, ${money(p.amount)})`
    );
    const rest = split.main - sum(split.notPlaced.map((p) => p.amount));
    say(
      oldest,
      `Did the payments of ${each.slice(0, -1).join(', ')} and ${
        each[each.length - 1]
      } go to ${q.to}, or were they ${
        q.paidAhead ? 'benefits for staff' : 'spent on staff'
      }? Ask the owner about each. If all of them went to ${q.to}, ${
        rest > ZERO ? money(rest) : 'nothing'
      } is left to pay in all.`
    );
  }
  for (const c of split.claims)
    for (const s of slices(mine, room, c.amount))
      say(
        s.o,
        `${c.name} of ${c.date} took ${money(
          c.amount
        )} off this account against wages. It is read as a benefit claimed from ${
          q.to
        } for staff, which doesn’t lower what is owed. If it took back what was withheld too much, ${left(
          s
        )} left to pay.`
      );
  // What comes off the next amount is said there. On the tax account it can be
  // for one kind by its link, and the other kind is open.
  const beside = (x: typeof split.over[number]) =>
    !takenOff(x) || q.other === 'tax';
  for (const b of split.over.filter(beside))
    for (const s of slices([...mine, ...others], room, b.amount))
      say(
        s.o,
        `${b.name} of ${b.date} paid ${money(
          b.amount
        )} more than was open then, and it isn’t taken off here. If that was ${
          q.paidAhead ? `paid to ${q.to} and was too much` : 'too much'
        }, ${left(s)} left to pay. If it was ${
          q.paidAhead ? 'for staff, or ' : ''
        }for an amount that was never booked, all of this is left to pay.`
      );
  for (const [o, x] of room)
    if (x < unpaidOf(o)) o.extra = { ...(o.extra ?? {}), unpaidAtLeast: x };

  if (split.notPlaced.length) {
    const owed = split.main + split.other;
    const waits = sum(split.notPlaced.map((p) => p.amount));
    issues.push({
      code: 'TAX_PAYMENT_NOT_PLACED',
      queue: q.key,
      entries: split.notPlaced.map((p) => p.name),
      amount: money(waits),
      message:
        q.other === 'tax'
          ? `The books don’t say which tax ${split.notPlaced
              .map((p) => p.name)
              .join(', ')} paid, so each shows in full. In all, ${money(
              owed - split.twice
            )} is still owed, not ${money(
              owed
            )}. Ask the owner what the payment slip says before they pay again. This settles by itself when both are paid. The next such payment should name the entry that withheld the tax (\`links\` of create_draft_journal_entry); one already posted can’t get a link.`
          : `The books don’t say whether ${split.notPlaced
              .map((p) => p.name)
              .join(', ')} went to ${q.to} or to staff, ${
              split.main > ZERO
                ? `so the ${q.kind} shows in full. Ask the owner before they pay the rest.`
                : `and nothing of the ${q.kind} is open now. Ask the owner.`
            } It settles by itself when the month is paid in full, or when the same amount comes in from ${
              q.to
            }.`,
    });
  }
  return issues;
}

/**
 * What stands in two items counts once in every sum: in the one that is due
 * first, so that no sum leaves more to spend than there is.
 */
function countOnce(all: Obligation[], twice: Units) {
  let left = twice;
  const day = (o: Obligation) =>
    o.id.endsWith('-opening') ? '' : o.date.used ?? '9999';
  for (const o of [...all].sort((a, b) => day(b).localeCompare(day(a)))) {
    const x = least(left, unpaidOf(o));
    if (x <= ZERO) continue;
    o.elsewhere = x;
    left -= x;
  }
}
