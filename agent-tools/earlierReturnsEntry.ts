/**
 * Pacioli (issue 277, part 1b): what the owner says the returns of the five
 * years before showed, saved with the CIT return's choices under a name of its
 * own (`earlierReturns`, CitReturnChoice): add-only, the latest row for a
 * return's year is in force. Only the owner saves it, signed in: it says what
 * was filed, and it lowers the tax. A Delegate and an agent can't.
 *
 * What was filed is a fact, also when it was wrong: an entry that doesn't fit
 * is saved, and the return then takes nothing off and says why. Refused is
 * only what isn't a year, an answer or an amount.
 */
import type { Fyo } from 'fyo';
import {
  CIT_RETURN_CHOICE,
  EARLIER_RETURNS_CHOICE,
} from 'models/regionalModels/vn/citReturnChoices';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { formatUnits, parseUnits, Units, WHOLE, ZERO } from './decimal';
import {
  EARLIER_QUESTIONS,
  EarlierAnswer,
  EarlierEntry,
  EarlierReturn,
  earlierYears,
  OLDER,
} from './earlierReturns';
import { fieldError } from './errors';

/** An entry as it is sent and stored: amounts as text, in đồng. */
export interface EarlierReturnsInput {
  returns: {
    year: string;
    filed: 'filed' | 'none' | 'unknown';
    c1?: string | null;
    c2?: string | null;
    isExempt?: boolean | null;
    took?: { of: string; amount: string }[] | null;
  }[];
  answers: { question: string; answer: EarlierAnswer }[];
}

const NOTHING = 'Nothing was saved.';
const text = (v: Units) => formatUnits(v, 0);

function amountOf(v: string, field: string, canBeNegative = false): Units {
  const n = parseUnits(v);
  if (n === null || n % WHOLE !== ZERO || (!canBeNegative && n < ZERO))
    throw fieldError(
      field,
      `"${v}" isn't an amount in whole đồng${
        canBeNegative ? '' : ' of 0 or more'
      }. ${NOTHING}`
    );
  return n;
}

/**
 * The entry as text, checked: the same entry gives the same text, whatever
 * the order it was sent in.
 */
export function earlierReturnsText(
  year: number,
  input: EarlierReturnsInput,
  prefix = ''
): string {
  const years = earlierYears(year);
  const byYear = new Map<number, EarlierReturnsInput['returns'][number]>();
  for (const [i, r] of input.returns.entries()) {
    const field = `${prefix}returns[${i}]`;
    const y = Number(r.year);
    if (!years.includes(y) || byYear.has(y))
      throw fieldError(
        `${field}.year`,
        `"${r.year}" ${
          byYear.has(y)
            ? 'is there twice'
            : `isn't one of the five years before ${year}`
        }. ${NOTHING}`
      );
    if (r.filed !== 'filed') {
      byYear.set(y, { year: String(y), filed: r.filed });
      continue;
    }
    if (!r.c1?.trim())
      throw fieldError(
        `${field}.c1`,
        `[C1] of the return for ${y} is missing. ${NOTHING}`
      );
    const c1 = amountOf(r.c1, `${field}.c1`, true);
    const c2 = r.c2?.trim() ? amountOf(r.c2, `${field}.c2`) : ZERO;
    const took = new Map<string, Units>();
    for (const [k, x] of (r.took ?? []).entries()) {
      const at = `${field}.took[${k}]`;
      const isYear = years.includes(Number(x.of)) && Number(x.of) < y;
      if ((x.of !== OLDER && !isYear) || took.has(x.of))
        throw fieldError(
          `${at}.of`,
          `"${x.of}" isn't a year before ${y} among the five, or is there twice. ${NOTHING}`
        );
      took.set(x.of, amountOf(x.amount, `${at}.amount`));
    }
    byYear.set(y, {
      year: String(y),
      filed: 'filed',
      c1: text(c1),
      c2: text(c2),
      ...(r.isExempt ? { isExempt: true } : {}),
      took: [...took]
        .filter(([, v]) => v !== ZERO)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([of, v]) => ({ of, amount: text(v) })),
    });
  }
  const answers = new Map<string, EarlierAnswer>();
  for (const [i, a] of input.answers.entries()) {
    if (
      !(EARLIER_QUESTIONS as readonly string[]).includes(a.question) ||
      answers.has(a.question)
    )
      throw fieldError(
        `${prefix}answers[${i}].question`,
        `"${a.question}" isn't one of the questions, or is there twice. ${NOTHING}`
      );
    answers.set(a.question, a.answer);
  }
  return JSON.stringify({
    returns: years.flatMap((y) => byYear.get(y) ?? []),
    answers: EARLIER_QUESTIONS.flatMap((question) => {
      const answer = answers.get(question);
      return answer ? [{ question, answer }] : [];
    }),
  });
}

/** The entry for the arithmetic. */
export function earlierEntryOf(input: EarlierReturnsInput): EarlierEntry {
  return {
    returns: input.returns.map(
      (r): EarlierReturn => ({
        year: Number(r.year),
        filed: r.filed,
        ...(r.filed === 'filed'
          ? {
              c1: parseUnits(r.c1 ?? '') ?? undefined,
              c2: parseUnits(r.c2 ?? '') ?? ZERO,
              isExempt: !!r.isExempt,
              took: Object.fromEntries(
                (r.took ?? []).map((x) => [x.of, parseUnits(x.amount) ?? ZERO])
              ),
            }
          : {}),
      })
    ),
    answers: Object.fromEntries(
      input.answers.map((a) => [a.question, a.answer])
    ),
  };
}

export interface SavedEarlierReturns {
  entry: EarlierReturnsInput;
  /** As stored, to tell whether a save changes it. */
  text: string;
  savedOn: string | null;
  savedBy: string;
  actionId: string | null;
}

/** The entry in force for the return of `year`, or null. */
export async function savedEarlierReturns(
  fyo: Fyo,
  year: number
): Promise<SavedEarlierReturns | null> {
  if (!fyo.schemaMap[CIT_RETURN_CHOICE]) return null;
  const rows = (await fyo.db.getAllRaw(CIT_RETURN_CHOICE, {
    fields: ['name', 'value', 'approverId', 'actionId', 'created'],
    filters: { choice: EARLIER_RETURNS_CHOICE, year: String(year) },
  })) as Record<string, unknown>[];
  // `created` can tie within a second: the autoincrement name breaks it.
  const last = rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  )[rows.length - 1];
  const value = String(last?.value ?? '').trim();
  if (!last || !value) return null;
  const created = new Date(String(last.created));
  return {
    entry: JSON.parse(value) as EarlierReturnsInput,
    text: value,
    savedOn: Number.isNaN(created.getTime())
      ? null
      : dateIn(created, (await companyTimeZone(fyo)).timeZone),
    savedBy: String(last.approverId ?? ''),
    actionId: last.actionId ? String(last.actionId) : null,
  };
}
