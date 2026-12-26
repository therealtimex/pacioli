/**
 * Issue 393: Vietnam's taxes on books kept in another currency. What a return
 * tool gives is in đồng; what only the ledger gives is in the books' currency.
 * A payment counts in the currency of the amount it pays, by its own two
 * figures: the books' and the đồng of its document (vndFiguresFor: as entered,
 * or at the rate recorded for it). Pacioli converts nothing: a payment with no
 * đồng figure leaves the amounts in đồng that it reaches unknown.
 */
import type { Fyo } from 'fyo';
import {
  refKey,
  VND_RATE_DOCUMENTS,
  vndFiguresFor,
} from 'models/regionalModels/vn/vndFigures';
import { abs, roundHalfAwayFromZero, Units, WHOLE, ZERO } from '../../decimal';
import {
  Correction,
  money,
  Obligation,
  Payment,
  sum,
  u,
  unpaidOf,
} from './common';
import { inDayOrder } from '../../tools/taxLedger';

type Doc = { schemaName: string; name: string };
const refOf = (d: Doc) => ({
  referenceType: d.schemaName,
  referenceName: d.name,
});

/** The đồng of a part of a document, and the rate that gave it. */
export interface Dong {
  vnd: Units;
  rate: string;
  source: string | null;
  /**
   * Half a cent of the books at the document's rate, where another line shares
   * the đồng: the books are kept to the cent, so they can't tell less apart.
   * Zero where the đồng are this tax's alone.
   */
  within: Units;
  /** The other taxes that share the đồng, by account. */
  sharedWith: string[];
}

/** Half of the books' smallest amount. */
const HALF_CENT = '0.005';

/**
 * The đồng figures of these documents, read once. `part` gives what `amount`,
 * in the books' currency, of a document's movement on `accounts` is in đồng:
 * its share of what the other lines come to; exchange differences aren't among
 * them. So đồng that left a đồng account count as they were entered, not as the
 * rounded dollars times a rate. Lines that pay another tax (333), and input VAT
 * set off (133), aren't "other lines": their tax was booked at a rate of its
 * own. All the taxes of a payment share its đồng by what each takes off. Null:
 * no đồng figure.
 */
export async function dongFigures(fyo: Fyo, docs: Doc[]) {
  const { documents } = docs.length
    ? await vndFiguresFor(fyo, docs.map(refOf))
    : { documents: new Map<string, never>() };
  const numbers = new Map(
    docs.length
      ? (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name', 'accountNumber', 'accountType'],
          })) as Record<string, string | null>[]
        ).map((a) => [a.name as string, a])
      : []
  );
  const under = (account: string, code: string) =>
    (numbers.get(account)?.accountNumber ?? '').startsWith(code);
  const isMoney = (account: string) =>
    ['Bank', 'Cash'].includes(numbers.get(account)?.accountType ?? '');
  const part = async (
    doc: Doc,
    accounts: string[],
    amount: Units
  ): Promise<Dong | null> => {
    const its = documents.get(refKey(refOf(doc)));
    if (!its) return null;
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { ...refOf(doc), reverted: false },
    })) as { account: string; debit: unknown; credit: unknown }[];
    const net = new Map<string, Units>();
    for (const r of rows)
      net.set(
        r.account,
        (net.get(r.account) ?? ZERO) + u(r.debit) - u(r.credit)
      );
    const own = sum(accounts.map((a) => net.get(a) ?? ZERO));
    const taxes = new Set(accounts);
    if (own > ZERO)
      for (const [a, x] of net)
        if ((under(a, '333') && x > ZERO) || (under(a, '133') && x < ZERO))
          taxes.add(a);
    const shared = sum([...taxes].map((a) => net.get(a) ?? ZERO));
    const others = Object.entries(its.byAccount).filter(([a]) => !taxes.has(a));
    const inDong = abs(sum(others.map(([, x]) => u(x))));
    const alone =
      taxes.size === accounts.length &&
      others.every(([a, x]) => isMoney(a) || u(x) === ZERO);
    return {
      vnd:
        shared === ZERO
          ? ZERO
          : roundHalfAwayFromZero((inDong * abs(amount)) / abs(shared), 0),
      rate: its.rate,
      source: its.source,
      // A rate can have more decimals than an amount.
      within: alone
        ? ZERO
        : (u(Number(its.rate).toFixed(6)) * u(HALF_CENT)) / WHOLE,
      sharedWith: [...taxes].filter(
        (a) => !accounts.includes(a) && under(a, '333')
      ),
    };
  };
  return { part };
}

export interface Settling extends Doc {
  date: string;
  /** In the books' currency. */
  amount: Units;
  kind: 'payment' | 'correction';
  dong: Dong | null;
  offset?: Units;
  why?: string;
}

/** What a payment says of đồng that count as paid, or not as paid beyond. */
export const notApart = (x: Units) =>
  `${money(
    x
  )} đồng can't be told apart from the other lines, as the books are kept to the cent`;

/**
 * As `allocate` (common.ts), where amounts in two currencies stand in one
 * queue: the oldest is settled first, each in its own currency. What is left
 * of a payment goes on in the proportion of its two figures. Once for each
 * payment, what the books can't tell apart (`within`) is neither open nor
 * overpaid; the payment says so.
 */
export function allocateInTwo(
  opening: Obligation | null,
  items: Obligation[],
  settling: Settling[],
  booksCurrency: string
): { overpaid: { amount: Units; currency: string }[]; noDong: Settling[] } {
  const open = [opening, ...items]
    .filter((o): o is Obligation => !!o && o.amount !== null && o.amount > ZERO)
    .sort(
      (a, b) =>
        (a === opening ? -1 : b === opening ? 1 : 0) ||
        (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
        a.id.localeCompare(b.id)
    );
  const over = new Map<string, Units>();
  const noDong: Settling[] = [];
  const put = (o: Obligation, e: Settling, take: Units, apart = ZERO) => {
    const row = {
      schemaName: e.schemaName,
      name: e.name,
      date: e.date,
      amount: take,
      ...(o.currency === 'VND' && e.dong
        ? { vndRate: e.dong.rate, vndRateSource: e.dong.source }
        : {}),
      ...(apart !== ZERO ? { note: notApart(apart) } : {}),
    };
    if (e.kind === 'payment') {
      o.paid += take;
      o.payments.push({ ...row, ...(e.offset ? { offset: e.offset } : {}) });
    } else {
      o.corrected += take;
      o.corrections.push({ ...row, why: e.why ?? '' });
    }
  };
  for (const e of [...settling].sort(inDayOrder)) {
    let left = e.amount;
    let dong = e.dong?.vnd ?? null;
    for (const o of open) {
      if (left <= ZERO) break;
      const room = unpaidOf(o);
      if (room <= ZERO) continue;
      if (o.currency !== 'VND') {
        const take = left < room ? left : room;
        if (dong !== null)
          dong -=
            take === left
              ? dong
              : roundHalfAwayFromZero((dong * take) / left, 0);
        left -= take;
        put(o, e, take);
        continue;
      }
      if (dong === null) {
        noDong.push(e);
        left = ZERO;
        break;
      }
      const apart = room - dong;
      if (apart !== ZERO && abs(apart) <= e.dong!.within) {
        put(o, e, room, abs(apart));
        left = ZERO;
        break;
      }
      const take = dong < room ? dong : room;
      left -= take === dong ? left : (left * take) / dong;
      dong -= take;
      if (take > ZERO) put(o, e, take);
    }
    if (left <= ZERO) continue;
    const [currency, amount] =
      dong === null ? [booksCurrency, left] : ['VND', dong];
    if (amount > ZERO)
      over.set(currency, (over.get(currency) ?? ZERO) + amount);
  }
  return {
    overpaid: [...over].map(([currency, amount]) => ({ currency, amount })),
    noDong,
  };
}

/**
 * The amounts in đồng that payments without a đồng figure may have paid: not
 * known, with what is owed and what to do.
 */
export function notKnownWithout(items: Obligation[], noDong: Settling[]) {
  if (!noDong.length) return;
  const names = noDong.map((e) => e.name).join(', ');
  const rated = noDong.every((e) =>
    (VND_RATE_DOCUMENTS as readonly string[]).includes(e.schemaName)
  );
  for (const o of items) {
    if (o.currency !== 'VND' || unpaidOf(o) <= ZERO) continue;
    o.extra = { ...o.extra, owed: money(o.amount as Units) };
    o.amount = null;
    o.basis = 'unknown';
    o.code = 'TAX_PAYMENT_WITHOUT_VND';
    o.reason = `${names} paid this tax, and the books don't say how many đồng: what is left to pay isn't known`;
    o.fact = rated
      ? `the đồng rate of ${names} (set_vnd_rates): the đồng on the payment slip ÷ the amount that left the account, with up to 9 decimals, not a bank’s rate of that day`
      : `${names} entered in đồng`;
  }
}

/** Why the balance of the account isn't held against the unpaid amounts. */
export const NOT_COMPARED =
  "the unpaid amounts are in đồng and the account is in the books' currency";

/** Payments and corrections as one list, each with its đồng. */
export const settlingOf = async (
  figures: Awaited<ReturnType<typeof dongFigures>>,
  accounts: string[],
  payments: Payment[],
  corrections: Correction[]
): Promise<Settling[]> => {
  const out: Settling[] = [];
  for (const [kind, list] of [
    ['payment', payments],
    ['correction', corrections],
  ] as const)
    for (const x of list)
      out.push({
        ...x,
        kind,
        dong: await figures.part(x, accounts, x.amount),
      });
  return out;
};
