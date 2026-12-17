/**
 * Pacioli (issue 138, task vn9 piece 2): the Household page's card for the
 * owner's money, and the answer given on it.
 *
 * The card's days are the returns card's year (Product/UX vn9 ask 1 S2-1),
 * to today while it runs, as the settlement's: on 1 January 2027 it still
 * shows 2026, whose settlement is due on 31 March 2027.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { VN_S2C_HKD } from 'regional/books/vnTT152';
import { evaluateBook } from './books/engine';
import { requireHousehold } from './household';
import { setOwnerAnswer } from './householdOwnerAnswers';
import type { OwnerAnswer } from './householdOwnerAnswers';
import type { HouseholdOwnerBeside } from './householdOwnerMoney';
import { AgentCallStore } from './store';

/** The documents an entry asked about can be. */
export const OWNER_ANSWER_SCHEMAS = [
  'JournalEntry',
  'PurchaseInvoice',
  'SalesInvoice',
  'Payment',
] as const;

async function besideOf(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<HouseholdOwnerBeside> {
  const book = await evaluateBook(
    { fyo, store: new AgentCallStore(fyo) },
    VN_S2C_HKD,
    { fromDate, toDate }
  );
  return book.beside!;
}

export async function householdOwnerCard(
  fyo: Fyo,
  today: string,
  year: number
) {
  const from = `${year}-01-01`;
  const end = `${year}-12-31`;
  const to = today < end ? today : end;
  return { year, from, to, ...(await besideOf(fyo, from, to)) };
}

/** The page's answer about one entry: the books don't move. */
export async function answerHouseholdOwnerMoney(
  fyo: Fyo,
  input: {
    schemaName: typeof OWNER_ANSWER_SCHEMAS[number];
    name: string;
    answer: OwnerAnswer;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
) {
  await requireHousehold(fyo, 'Nothing was changed.');
  return setOwnerAnswer(fyo, input, async () => {
    const [row] = (await fyo.db.getAllRaw(input.schemaName, {
      fields: ['date'],
      filters: { name: input.name },
    })) as Record<string, unknown>[];
    const day = row ? calendarDateString(row.date) : null;
    if (!day) return false;
    // The entry's year, as the card asks: a status can change within it.
    const y = day.slice(0, 4);
    const { toCheck } = await besideOf(fyo, `${y}-01-01`, `${y}-12-31`);
    return [
      ...toCheck.costs.documents,
      ...toCheck.revenue.documents,
      ...toCheck.answered,
    ].some(
      (d) =>
        d.referenceType === input.schemaName && d.referenceName === input.name
    );
  });
}
