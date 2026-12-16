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

/** Answers saved on this visit that the page hasn't read back yet. */
export type SavedAnswers = Readonly<Record<string, OwnerMoneyRow['answer']>>;

/**
 * The card with those answers on their rows (Product/UX ask 2 S3-2): a
 * saved answer shows at once, and still does when the page can't be read
 * again. Only the rows and the number unanswered; the figures stay the
 * server's. An answer taken back puts its row in its group again.
 */
export function withSaved(
  card: OwnerMoneyCard,
  saved: SavedAnswers
): OwnerMoneyCard {
  if (!Object.keys(saved).length) return card;
  const mark = <T extends OwnerMoneyRow>(r: T): T => {
    const k = ownerRowKey(r);
    return k in saved ? { ...r, answer: saved[k] } : r;
  };
  const answered = card.toCheck.answered.map(mark);
  const side = (s: OwnerMoneySide) => ({
    ...card.toCheck[s],
    documents: [
      ...card.toCheck[s].documents.map(mark),
      ...answered.filter(
        (r) => r.side === s && r.answer?.answer !== 'business'
      ),
    ],
  });
  const costs = side('costs');
  const revenue = side('revenue');
  return {
    ...card,
    toCheck: {
      ...card.toCheck,
      costs,
      revenue,
      answered: answered.filter((r) => r.answer?.answer === 'business'),
      unanswered: [...costs.documents, ...revenue.documents].filter(
        (r) => !r.answer
      ).length,
    },
  };
}
