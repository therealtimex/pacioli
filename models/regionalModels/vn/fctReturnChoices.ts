/**
 * Pacioli (#128, task fc1): the foreign contractor (FCT) choices the owner
 * saved on the VAT return and CIT quarters pages, so the returns and the
 * agent's answers read them without the agent restating them. Append-only
 * (FctReturnChoice), as CitReturnChoice: earlier rows stay as the history.
 *
 * - `fctContractors` (get_vat_return's argument): the parties whose VAT
 *   withheld goes into [23]/[24]. Saved for a year and carried forward:
 *   the list in force for a year is the latest saved for that year or,
 *   failing that, for the nearest earlier year. A later year's save never
 *   moves an earlier year's answer. Their terms stay on the party.
 * - `fctPayments` (get_cit_quarters' / get_cit_return's argument): the
 *   payments from 3334 that pay a contractor's CIT, for that year only.
 *
 * - `declareByMonth` (#109, get_fct_return's due dates): the stretches of
 *   months the company declares by month, [{from, stop}], the whole answer:
 *   the latest row is the one in force, and its `year` is only where it was
 *   filed.
 * - `taxForPayment` (#109/#111, task vn11): the payment a posted entry that
 *   only withholds a contractor's tax is for, {party, withholding, payment};
 *   the latest row for a withholding entry is in force, `payment` null
 *   takes the link away. get_fct_return reads it; it posts nothing.
 * - `goodsPricedApart` (issue 382): whether a contractor's goods and services
 *   have prices of their own, {party, bill, goods, apart}: for all their bills
 *   (`bill` null) or for one, whose answer wins. `goods` are the row names of
 *   the bill's lines that are goods; `apart` null takes the answer away. The
 *   latest row for a contractor or a bill is in force, in every year.
 *
 * The other values are a JSON array of names (a party name can hold a comma). An
 * empty array is a choice too: the owner said none (contractor VAT off, or
 * no payment is a contractor's), as an empty list passed in the call says.
 * Nothing here is signed, posted or read by the approval gate.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';

export const FCT_RETURN_CHOICE = 'FctReturnChoice';
export const FCT_CHOICES = ['fctContractors', 'fctPayments'] as const;
export type FctChoice = typeof FCT_CHOICES[number];

/** One saved list: its names, the year it was saved for, and its record. */
export interface SavedFctChoice {
  value: string[];
  /** The year the row was saved for (earlier than asked: carried forward). */
  year: string;
  name: string;
  actionId: string | null;
  savedOn: string | null;
}

export type SavedFctChoices = Record<FctChoice, SavedFctChoice | null>;

/** A stored value → its names; anything unreadable is no names. */
export function namesOf(v: unknown): string[] {
  try {
    const parsed = JSON.parse(String(v ?? '[]')) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x !== '')
      : [];
  } catch {
    return [];
  }
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

/**
 * The choices in force for `year`: the contractors saved for it or carried
 * from the nearest earlier year saved; the payments saved for it. A list
 * saved empty is `value: []` (the owner's "none"); never saved is null.
 * With `day`, as they were at its end, in the company's time zone.
 */
export async function savedFctChoices(
  fyo: Fyo,
  year: string | number,
  day?: string
): Promise<SavedFctChoices> {
  const out: SavedFctChoices = { fctContractors: null, fctPayments: null };
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return out;
  const y = Number(year);
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'choice', 'year', 'value', 'actionId', 'created'],
  })) as Record<string, unknown>[];
  // The latest last: `created` can tie within a second, the autoincrement
  // name breaks it.
  rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  );
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  for (const choice of FCT_CHOICES) {
    const mine = rows.filter((r) => {
      const ry = Number(r.year);
      return (
        r.choice === choice &&
        Number.isInteger(ry) &&
        (!day || (dayOf(r.created, zone) ?? '') <= day) &&
        (choice === 'fctContractors' ? ry <= y : ry === y)
      );
    });
    if (!mine.length) continue;
    // The nearest year saved (the asked one, else the latest earlier one),
    // and within it the latest row.
    const nearest = Math.max(...mine.map((r) => Number(r.year)));
    const r = mine.filter((x) => Number(x.year) === nearest).pop()!;
    out[choice] = {
      value: namesOf(r.value),
      year: String(nearest),
      name: String(r.name),
      actionId: r.actionId ? String(r.actionId) : null,
      savedOn: dayOf(r.created, zone),
    };
  }
  return out;
}

/** Every contractor on any list the owner saved, for any year. */
export async function savedContractorNames(fyo: Fyo): Promise<string[]> {
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return [];
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['value'],
    filters: { choice: 'fctContractors' },
  })) as Record<string, unknown>[];
  return rows.flatMap((r) => namesOf(r.value));
}

/* ---- declared by month (#109) ---- */

export const DECLARE_BY_MONTH = 'declareByMonth';
/** A stretch of months declared by month; YYYY-MM. */
export interface ByMonthPeriod {
  from: string;
  /** The first month declared for each payment again; null: still by month. */
  stop: string | null;
}
/** Whether `month` (YYYY-MM) is in one of the stretches. */
export const declaredByMonth = (periods: ByMonthPeriod[], month: string) =>
  periods.some((p) => month >= p.from && (!p.stop || month < p.stop));

/** The stretches the owner saved last; none: for each payment, the rule. */
export async function savedDeclareByMonth(
  fyo: Fyo
): Promise<{ periods: ByMonthPeriod[]; savedOn: string | null }> {
  const never = { periods: [], savedOn: null };
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return never;
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'value', 'created'],
    filters: { choice: DECLARE_BY_MONTH },
  })) as Record<string, unknown>[];
  // Append-only with autoincrement names: the highest is the latest.
  const r = rows.sort((a, b) => Number(a.name) - Number(b.name)).pop();
  if (!r) return never;
  return {
    periods: JSON.parse(String(r.value)) as ByMonthPeriod[],
    savedOn: dayOf(r.created, (await companyTimeZone(fyo)).timeZone),
  };
}

/* ---- the payment a withholding entry's tax is for (vn11) ---- */

export const TAX_FOR_PAYMENT = 'taxForPayment';
export interface DocRef {
  schemaName: string;
  name: string;
}
export const docKey = (d: DocRef) => `${d.schemaName}\u0000${d.name}`;
/** A link in force: the owner said this entry's tax is that payment's. */
export interface TaxLink {
  party: string;
  withholding: DocRef;
  payment: DocRef;
  /** The day it was saved, in the company's time zone. */
  savedOn: string | null;
  actionId: string | null;
}

const refOf = (v: unknown): DocRef | null => {
  const r = v as Record<string, unknown> | null;
  return r &&
    typeof r.schemaName === 'string' &&
    typeof r.name === 'string' &&
    r.schemaName &&
    r.name
    ? { schemaName: r.schemaName, name: r.name }
    : null;
};

/** The links in force: the latest row for each withholding entry. */
export async function savedTaxLinks(fyo: Fyo): Promise<TaxLink[]> {
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return [];
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'value', 'actionId', 'created'],
    filters: { choice: TAX_FOR_PAYMENT },
  })) as Record<string, unknown>[];
  if (!rows.length) return [];
  // Append-only with autoincrement names: a later row replaces an earlier.
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  const zone = (await companyTimeZone(fyo)).timeZone;
  const latest = new Map<string, TaxLink | null>();
  for (const r of rows) {
    let v: Record<string, unknown>;
    try {
      v = JSON.parse(String(r.value)) as Record<string, unknown>;
    } catch {
      continue;
    }
    const withholding = refOf(v.withholding);
    if (!withholding || typeof v.party !== 'string') continue;
    const payment = refOf(v.payment);
    latest.set(
      docKey(withholding),
      payment
        ? {
            party: v.party,
            withholding,
            payment,
            savedOn: dayOf(r.created, zone),
            actionId: r.actionId ? String(r.actionId) : null,
          }
        : null
    );
  }
  return [...latest.values()].filter((x): x is TaxLink => !!x);
}

/* ---- goods and services priced separately (issue 382) ---- */

export const GOODS_PRICED_APART = 'goodsPricedApart';
/** An answer in force, for a contractor or for one of their bills. */
export interface GoodsApart {
  party: string;
  /** Null: for the contractor's bills without an answer of their own. */
  bill: string | null;
  /** On a bill: the row names of its lines that are goods. */
  goods: string[];
  apart: boolean;
  savedOn: string | null;
  actionId: string | null;
}

/** The answers in force; `day`: at the end of that day. */
export async function savedGoodsApart(
  fyo: Fyo,
  day?: string
): Promise<GoodsApart[]> {
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return [];
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'value', 'actionId', 'created'],
    filters: { choice: GOODS_PRICED_APART },
  })) as Record<string, unknown>[];
  if (!rows.length) return [];
  // Append-only with autoincrement names: a later row replaces an earlier.
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  const zone = (await companyTimeZone(fyo)).timeZone;
  const latest = new Map<string, GoodsApart | null>();
  for (const r of rows) {
    let v: Record<string, unknown> | null;
    try {
      v = JSON.parse(String(r.value)) as Record<string, unknown> | null;
    } catch {
      continue;
    }
    if (!v || typeof v.party !== 'string' || !v.party) continue;
    const savedOn = dayOf(r.created, zone);
    if (day && savedOn && savedOn > day) continue;
    const bill = typeof v.bill === 'string' && v.bill ? v.bill : null;
    latest.set(
      `${v.party}\u0000${bill ?? ''}`,
      typeof v.apart === 'boolean'
        ? {
            party: v.party,
            bill,
            goods: bill ? namesOf(JSON.stringify(v.goods ?? [])) : [],
            apart: v.apart,
            savedOn,
            actionId: r.actionId ? String(r.actionId) : null,
          }
        : null
    );
  }
  return [...latest.values()].filter((x): x is GoodsApart => !!x);
}

/** The answer for one bill of a contractor: its own, else the contractor's. */
export const goodsApartFor = (
  answers: GoodsApart[],
  party: string,
  bill: string
): GoodsApart | null =>
  answers.find((a) => a.party === party && a.bill === bill) ??
  answers.find((a) => a.party === party && a.bill === null) ??
  null;
