/**
 * Pacioli (issue 265, task co1 round 2 step 4): what an owner's statement
 * for a cooperative's year holds (CooperativeYearStatement.value, JSON), by
 * kind, read strictly. A value that doesn't parse, or has a key too many,
 * too few or of another form, is null: not in force, and named by the
 * caller, never read as 0. The same check runs before one is written.
 *
 * Pure: whether a value still fits the books is the split's to say.
 */
import { CooperativePurpose, isPurpose } from 'models/cooperative/linePurposes';

export const VALUE_KINDS = [
  'tax',
  'management-basis',
  'cost-list',
  'not-separable',
  'fund-interest',
] as const;
export type ValueKind = typeof VALUE_KINDS[number];

/** Each side's part of the year's income tax; one can be below zero. */
export interface TaxParts {
  members: string;
  others: string;
  fund: string;
}

/** The members' part of management costs, as an exact fraction. */
export interface ManagementBasis {
  numerator: string;
  denominator: string;
  /** The basis in the owner's words, such as "by revenue". */
  words: string;
  /** The year's figures it was stated on; moved since: out of date. */
  revenue: string;
  management: string;
}

export interface CostListItem {
  account: string;
  /** Only this journal entry's rows on the account; empty: all of them. */
  entry: string;
  side: CooperativePurpose | 'shared';
}

export interface StatementValues {
  tax: TaxParts;
  'management-basis': ManagementBasis;
  'cost-list': { items: CostListItem[] };
  'not-separable': Record<string, never>;
  'fund-interest': { answer: 'yes' | 'no' };
}

const DECIMAL = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const WHOLE = /^(0|[1-9]\d*)$/;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields =>
  !!v && typeof v === 'object' && !Array.isArray(v);
/** Exactly these keys: one more may mean something Pacioli doesn't read. */
const hasKeys = (v: Fields, ...keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every((k) => k in v);
const matches = (v: unknown, form: RegExp) =>
  typeof v === 'string' && form.test(v);
const said = (v: unknown) => typeof v === 'string' && !!v.trim();

function costItem(v: unknown): boolean {
  return (
    isObject(v) &&
    hasKeys(v, 'account', 'entry', 'side') &&
    said(v.account) &&
    typeof v.entry === 'string' &&
    (v.side === 'shared' || isPurpose(v.side))
  );
}

const CHECKS: Record<ValueKind, (v: Fields) => boolean> = {
  tax: (v) =>
    hasKeys(v, 'members', 'others', 'fund') &&
    Object.values(v).every((x) => matches(x, DECIMAL)),
  'management-basis': (v) =>
    hasKeys(v, 'numerator', 'denominator', 'words', 'revenue', 'management') &&
    matches(v.numerator, WHOLE) &&
    matches(v.denominator, WHOLE) &&
    BigInt(v.denominator as string) > 0n &&
    BigInt(v.numerator as string) <= BigInt(v.denominator as string) &&
    said(v.words) &&
    matches(v.revenue, DECIMAL) &&
    matches(v.management, DECIMAL),
  'cost-list': (v) => {
    if (!hasKeys(v, 'items') || !Array.isArray(v.items)) return false;
    if (!v.items.every(costItem)) return false;
    // An account, or an entry on it, named twice has no one side.
    const named = (v.items as CostListItem[]).map(
      (i) => `${i.account}\n${i.entry}`
    );
    return new Set(named).size === named.length;
  },
  'not-separable': (v) => hasKeys(v),
  'fund-interest': (v) =>
    hasKeys(v, 'answer') && (v.answer === 'yes' || v.answer === 'no'),
};

/** The value, when it is one of `kind`; else null. */
export function readStatementValue<K extends ValueKind>(
  kind: K,
  stored: unknown
): StatementValues[K] | null {
  let v: unknown;
  try {
    v = JSON.parse(String(stored ?? ''));
  } catch {
    return null;
  }
  return isObject(v) && CHECKS[kind](v)
    ? (v as unknown as StatementValues[K])
    : null;
}

/** The value as it is stored; refuses one the reader wouldn't take. */
export function writeStatementValue<K extends ValueKind>(
  kind: K,
  value: StatementValues[K]
): string {
  const stored = JSON.stringify(value);
  if (!readStatementValue(kind, stored))
    throw new Error(`This isn't a value of a ${kind} statement.`);
  return stored;
}
