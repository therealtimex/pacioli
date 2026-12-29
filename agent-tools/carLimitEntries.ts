/**
 * Issue 381: the entry that takes a car's VAT over the limit off 1331 or 1332
 * and into the car's price or a cost. The one place that recognises it, for the
 * return, its tie with the ledger, the tax calendar and the reading of foreign
 * contractors' entries.
 *
 * It has a link to the bill or to its debit note; besides VAT it has only fixed
 * assets and costs; and with those before it, it has moved exactly the amount
 * of an answer about the bill, or nothing any more. A bill paid in cash can
 * need an entry of the same shape, so whatever doesn't fit is named (`unclear`)
 * and counted as nothing; also one that puts VAT on a cost and has another
 * account besides, such as a rounding line. A refund, or an extra cost with its
 * own VAT, is no such entry.
 *
 * With 1332 set off before, the tax to pay rises: a second entry then puts the
 * amount from 1332 on 33311 (`onlyVat`). It moves nothing of the credit.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { accountsBelow } from './accountsBelow';
import { CarLimitAnswer } from './carLimitAnswers';
import { parseUnits, Units, ZERO } from './decimal';
import { ledgerDateToISO } from './money';

export interface CarEntry {
  name: string;
  date: string;
  /** Off the input VAT, or on the VAT to pay; below zero: put back. */
  amount: Units;
  /** The same in đồng, as the answers are: other in books of another currency. */
  dong: Units;
}

export interface CarEntries {
  taken: CarEntry[];
  unclear: CarEntry[];
  onlyVat: CarEntry[];
}

export interface VatAccounts {
  output: string[];
  /** 1331 first. */
  inputs: string[];
}

const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const abs = (x: Units) => (x < ZERO ? -x : x);
const CENT = parseUnits('0.01')!;
const ONE = parseUnits('1')!;

/**
 * Of books in another currency: the đồng for one of theirs, by this bill. Its
 * rate in đồng is for its own currency, which can be đồng itself.
 */
export async function dongPerBook(
  fyo: Fyo,
  bill: string,
  rate: string | undefined
): Promise<Units> {
  const [doc] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['exchangeRate'],
    filters: { name: bill },
  })) as { exchangeRate: unknown }[];
  const inBooks = u(doc?.exchangeRate ?? 1);
  return inBooks > ZERO ? (u(rate ?? 1) * ONE) / inBooks : ZERO;
}

/** The entries of each bill that was ever answered about, by the bill. */
export async function carLimitEntries(
  fyo: Fyo,
  { output, inputs }: VatAccounts,
  /** All answers there were: an entry can be for an earlier one. */
  history: CarLimitAnswer[],
  /** Books in another currency than đồng. */
  foreignBooks = false
): Promise<Map<string, CarEntries>> {
  const out = new Map<string, CarEntries>();
  /** By bill, the amounts answered, in đồng, each with its bill's rate then. */
  type Answered = { amount: Units; rate: Units };
  const answered = new Map<string, Answered[]>();
  for (const a of history) {
    const amounts = [a, ...a.after]
      .map((x) => parseUnits(x.amount)!)
      .filter((x) => x !== ZERO);
    if (!amounts.length) continue;
    const at = answered.get(a.bill) ?? [];
    const rate = foreignBooks
      ? await dongPerBook(fyo, a.bill, a.basis.rate?.rate)
      : ONE;
    at.push(...amounts.map((amount) => ({ amount, rate })));
    answered.set(a.bill, at);
  }
  if (!answered.size) return out;
  const links = (await fyo.db.getAllRaw('JournalEntryLink', {
    fields: ['parent', 'linkedType', 'linkedName'],
    filters: { linkedType: ModelNameEnum.PurchaseInvoice },
  })) as { parent: string; linkedName: string }[];
  if (!links.length) return out;
  const billOf = new Map([...answered.keys()].map((b) => [b, b]));
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { returnAgainst: ['in', [...answered.keys()]] },
  })) as { name: string; returnAgainst: string }[])
    billOf.set(r.name, r.returnAgainst);
  /** By entry, the bills it is about; null for one of nobody's. */
  const about = new Map<string, Set<string | null>>();
  for (const l of links) {
    const of = about.get(l.parent) ?? new Set();
    about.set(l.parent, of.add(billOf.get(l.linkedName) ?? null));
  }
  const names = [...about].filter(([, of]) => [...of].some((b) => b !== null));
  if (!names.length) return out;

  const costs = new Set([
    ...(await accountsBelow(fyo, ['211', '212', '213', '241'], {
      anyNumber: true,
    })),
    ...(
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: 'Expense' },
      })) as { name: string }[]
    ).map((a) => a.name),
  ]);
  interface Read extends Omit<CarEntry, 'dong'> {
    onOutput: Units;
    cost: boolean;
    other: boolean;
  }
  const entries = new Map<string, Read>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'referenceName', 'date', 'debit', 'credit'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', names.map(([name]) => name)],
      reverted: false,
    } as never,
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    const e: Read = entries.get(name) ?? {
      name,
      date: ledgerDateToISO(r.date) ?? '',
      amount: ZERO,
      onOutput: ZERO,
      cost: false,
      other: false,
    };
    const account = String(r.account);
    const credit = u(r.credit) - u(r.debit);
    if (inputs.includes(account)) e.amount += credit;
    else if (output.includes(account)) {
      e.amount += credit;
      e.onOutput += credit;
    } else if (costs.has(account)) e.cost = true;
    else e.other = true;
    entries.set(name, e);
  }
  const inOrder = [...entries.values()]
    .filter((e) => !e.other || (e.cost && e.amount > ZERO))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.name.localeCompare(b.name, undefined, { numeric: true })
    );
  for (const [bill, amounts] of answered) {
    const { rate } = amounts[amounts.length - 1];
    const of: CarEntries = { taken: [], unclear: [], onlyVat: [] };
    /** An answer's amount; in other books by the bill's rate, to the cent. */
    const amountIs = (x: Units) =>
      amounts.find(({ amount, rate: at }) =>
        foreignBooks
          ? abs((x * at) / ONE - amount) <= (at * CENT) / ONE
          : x === amount
      )?.amount;
    const isAmount = (x: Units) => amountIs(x) !== undefined;
    /** An answer's own amount where it is one: no đồng is lost to a cent. */
    const inDong = (x: Units) =>
      amountIs(x) ?? (foreignBooks ? (x * rate) / ONE : x);
    let moved = ZERO;
    for (const { name, date, amount, onOutput, cost, other } of inOrder) {
      const its = about.get(name)!;
      if (!its.has(bill)) continue;
      if (!cost) {
        if (amount === ZERO && its.size === 1 && isAmount(abs(onOutput)))
          of.onlyVat.push({
            name,
            date,
            amount: onOutput,
            dong: inDong(onOutput),
          });
        continue;
      }
      if (amount === ZERO) continue;
      const now = moved + amount;
      if (!other && its.size === 1 && (now === ZERO || isAmount(now))) {
        const dong = inDong(now) - inDong(moved);
        of.taken.push({ name, date, amount, dong });
        moved = now;
      } else of.unclear.push({ name, date, amount, dong: inDong(amount) });
    }
    // Two that fit, and it can't be told which is the car's.
    if (of.unclear.some((e) => isAmount(e.amount)) && moved !== ZERO) {
      of.unclear = [...of.taken, ...of.unclear].sort((a, b) =>
        a.date.localeCompare(b.date)
      );
      of.taken = [];
    }
    out.set(bill, of);
  }
  return out;
}

/** The entries that are a car's, whoever else reads 1331 and 33311. */
export const carEntryNames = (of: Map<string, CarEntries>): Set<string> =>
  new Set(
    [...of.values()].flatMap((x) =>
      [...x.taken, ...x.onlyVat].map((e) => e.name)
    )
  );
