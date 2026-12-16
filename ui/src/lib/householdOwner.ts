/**
 * issue 138 (task vn9): the Household page's card for the owner's money, as
 * `GET /api/view/household` gives it (`ownerMoney`, agent-tools VIEW.md),
 * over the returns card's year. Pure helpers for HouseholdOwnerCard.
 */
import type { Words3 } from './household';

export type OwnerAnswer = 'owner' | 'business';
export interface OwnerMoneyRow {
  referenceType: string;
  referenceName: string;
  date: string;
  description: string | null;
  amount: string;
  matched: string[];
  answer: { answer: OwnerAnswer; by: string; at: string | null } | null;
  correction: { approval: string; status: 'pending' | 'approved' } | null;
}
export interface OwnerMoneyGroup {
  words: Words3;
  total: string;
  documents: OwnerMoneyRow[];
  effect: {
    pitAsBooked: string;
    pitIfAllOwners: string;
    difference: string;
  } | null;
}
export type OwnerMoneySide = 'costs' | 'revenue';
export interface OwnerMoneyCard {
  year: number;
  from: string;
  to: string;
  putIn: { total: string };
  takenOut: {
    total: string;
    byKind: Record<
      'takenOut' | 'personalSpending' | 'ownerPay' | 'unstated',
      string
    >;
  };
  toCheck: {
    count: number;
    unanswered: number;
    total: string;
    costs: OwnerMoneyGroup;
    revenue: OwnerMoneyGroup;
    answered: (OwnerMoneyRow & { side: OwnerMoneySide })[];
    limit: Words3;
  };
}

/** How many rows a group shows before "Show all" (Product/UX ask 1 Q3). */
export const OWNER_ROWS_FIRST = 10;

export const ownerRowKey = (r: {
  referenceType: string;
  referenceName: string;
}) => `${r.referenceType}:${r.referenceName}`;

/**
 * A group's rows as this visit to the page shows them (Product/UX ask 1
 * S3-2): an entry answered "the business's" here keeps its place, with its
 * answer and Undo, though the server has moved it to `answered`. One
 * corrected meanwhile leaves; `kept` are the keys shown so far.
 */
export function ownerRows(
  card: OwnerMoneyCard,
  side: OwnerMoneySide,
  kept: readonly string[]
): OwnerMoneyRow[] {
  const open = card.toCheck[side].documents;
  const now = new Map<string, OwnerMoneyRow>();
  for (const r of open) now.set(ownerRowKey(r), r);
  for (const r of card.toCheck.answered)
    if (r.side === side && kept.includes(ownerRowKey(r)))
      now.set(ownerRowKey(r), r);
  const order = [...kept, ...open.map(ownerRowKey)];
  return [...new Set(order)].flatMap((k) => {
    const r = now.get(k);
    return r ? [r] : [];
  });
}
